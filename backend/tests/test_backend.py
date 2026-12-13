import hashlib
import json
import socket
import stat
from zipfile import ZipFile, ZipInfo

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from backend.app import corpus as corpus_module
from backend.app.context import ContextOverflow, prepare
from backend.app.corpus import Corpus, ImportProblem, ingest, make_source
from backend.app.graph import GraphBuilder, impact, parse_graph
from backend.app.main import create_app
from backend.app.models import AnalysisResult, Graph, SourceRef
from backend.app.providers import ReplayUnavailable, provenance, replay, utc_now, validate_response
from benchmarks.run import dataset_corpus
from datasets.generator.generate import CURRENT, HISTORICAL, OBSERVED, QUESTIONS, generate


@pytest.fixture(scope="module")
def dataset(tmp_path_factory):
    path = tmp_path_factory.mktemp("dataset")
    generate(path, "smoke", 1701)
    return path


@pytest.fixture
def client(tmp_path, monkeypatch):
    def forbid_network(*args, **kwargs):
        pytest.fail("Offline operation attempted a network connection")

    # The tokenizer vocabulary is cached during dependency setup.
    corpus_module.encoding()
    monkeypatch.setattr(socket, "create_connection", forbid_network)
    with TestClient(create_app(tmp_path / "store.sqlite3", tmp_path / "recordings", tmp_path / "reports")) as api:
        yield api


def import_current(client, dataset):
    return client.post("/api/snapshots/import", json={
        "path": str(dataset / "snapshots" / CURRENT),
        "snapshotId": CURRENT, "observedAt": OBSERVED[CURRENT],
    })


def test_startup_import_source_viewer_and_local_analysis(client, dataset):
    assert client.get("/api/snapshots").json() == {"snapshots": []}
    response = import_current(client, dataset)
    assert response.status_code == 201, response.text
    expected = json.loads((dataset / "manifests" / f"{CURRENT}.json").read_text(encoding="utf-8"))
    assert response.json() == expected == client.get(f"/api/snapshots/{CURRENT}/manifest").json()
    assert import_current(client, dataset).json() == expected
    assert client.get("/api/snapshots").json()["snapshots"] == [expected]

    change = next(document for document in expected["sources"] if document["relativePath"].endswith("bracken-change.md"))
    response = client.get(f"/api/sources/{change['id']}?startLine=2&endLine=3")
    assert response.status_code == 200
    assert [row["lineNumber"] for row in response.json()["lines"]] == [2, 3]
    assert "CHG-214" in client.get(f"/api/sources/{change['id']}?endLine=1").json()["lines"][0]["text"]
    assert client.get(f"/api/sources/{change['id']}?endLine=999").status_code == 416
    assert client.get("/api/sources/unknown").status_code == 404

    request = {"snapshotIds": [CURRENT], "question": QUESTIONS["interruption"]["question"]}
    preview = client.post("/api/context/preview", json=request).json()
    assert preview["estimatedInputTokens"] > expected["estimatedTokens"]
    assert preview["selectedSources"] == [source["id"] for source in expected["sources"]]
    assert "evaluator/answer-key" not in preview["payload"][1]["content"]
    assert "rootCausePattern" not in preview["payload"][1]["content"]
    response = client.post("/api/analyses", json=request)
    assert response.status_code == 201, response.text
    run = response.json()
    assert run["provenance"]["mode"] == "mock"
    assert run["provenance"]["promptHash"] == preview["promptHash"]
    assert run["result"]["findings"]
    assert client.get(f"/api/analyses/{run['id']}").json() == run
    assert client.post("/api/analyses", json={**request, "mode": "live"}).status_code == 422
    assert client.post("/api/analyses", json={**request, "mode": "recorded"}).status_code == 404
    assert client.post("/api/context/preview", json={**request, "maxInputTokens": 4_000}).status_code == 413
    assert client.get("/api/benchmarks").json() == {"reports": []}


def test_structured_redaction_preserves_lines_and_json():
    raw = b'{\n  "password": "fictional",\n  "access_token": 123,\n  "site": "slate"\n}\n'
    normalized = corpus_module.normalize(raw, "structured.json")
    assert json.loads(normalized) == {"password": "[redacted]", "access_token": "[redacted]", "site": "slate"}
    assert normalized.count("\n") == raw.count(b"\n")


def test_snapshot_immutable_and_sanitized(tmp_path, client):
    directory = tmp_path / "text"
    directory.mkdir()
    document = directory / "example.txt"
    document.write_bytes(b"password=fictional-example\r\nkeep this line\r\n")
    response = client.post("/api/snapshots/import", json={"path": str(directory)})
    assert response.status_code == 201
    source = response.json()["sources"][0]
    assert source["sha256"] == hashlib.sha256(b"password=[redacted]\nkeep this line\n").hexdigest()
    lines = client.get(f"/api/sources/{source['id']}?startLine=1&endLine=1").json()["lines"]
    assert lines == [{"lineNumber": 1, "text": "password=[redacted]"}]
    document.write_text("different source", encoding="utf-8")
    assert client.post("/api/snapshots/import", json={"path": str(directory)}).status_code == 409
    assert client.get(f"/api/sources/{source['id']}").json()["lines"][0]["text"] == "password=[redacted]"


@pytest.mark.parametrize("member", ["../x.txt", "root/../../x.txt", "C:/x.txt", "/x.txt", "root\\x.txt", "Evaluator/answer-key.json"])
def test_unsafe_zip_members(tmp_path, member):
    path = tmp_path / "unsafe.zip"
    stored = member.replace("\\", "/")
    with ZipFile(path, "w") as archive:
        archive.writestr(stored, "text")
    if stored != member:
        path.write_bytes(path.read_bytes().replace(stored.encode(), member.encode()))
    with pytest.raises(ImportProblem, match="Unsafe"):
        ingest(path, "snap")


def test_size_binary_symlink_and_archive_import(tmp_path, monkeypatch):
    directory = tmp_path / "input"
    directory.mkdir()
    file = directory / "x.txt"
    file.write_bytes(b"\x00invalid")
    with pytest.raises(ImportProblem, match="binary"):
        ingest(directory, "snap")
    monkeypatch.setattr(corpus_module, "MAX_FILE_BYTES", 12)
    file.write_bytes(b"x" * 13)
    with pytest.raises(ImportProblem, match="size limit"):
        ingest(directory, "snap")
    archive = tmp_path / "valid.zip"
    with ZipFile(archive, "w") as writer:
        writer.writestr("sub/x.txt", "a\nb")
    assert ingest(archive, "snap").sources[0].lines == ["a", "b"]
    symlink = ZipInfo("link.txt")
    symlink.create_system = 3
    symlink.external_attr = (stat.S_IFLNK | 0o777) << 16
    with ZipFile(archive, "w") as writer:
        writer.writestr(symlink, "target.txt")
    with pytest.raises(ImportProblem, match="entry type"):
        ingest(archive, "snap")
    try:
        (directory / "link.txt").symlink_to(archive)
    except OSError:
        pytest.skip("Filesystem does not permit symlink creation")
    with pytest.raises(ImportProblem, match="Symlinks"):
        ingest(directory, "snap")


def test_corpus_budget_determinism_and_visibility(dataset):
    corpus = dataset_corpus(dataset, [CURRENT, HISTORICAL])
    question = QUESTIONS["drift"]["question"]
    first = prepare(corpus, question, [CURRENT, HISTORICAL])
    second = prepare(Corpus.ordered(reversed(corpus.sources)), question, [CURRENT, HISTORICAL])
    assert first.prompt_hash == second.prompt_hash
    assert len(first.ranges) == len(corpus.sources)
    with pytest.raises(ContextOverflow, match="Full context needs"):
        prepare(corpus, question, [CURRENT, HISTORICAL], budget=4_000)
    for strategy in ("retrieval", "limited"):
        reduced = prepare(corpus, question, [CURRENT, HISTORICAL], strategy, budget=4_000)
        assert reduced.estimated_input_tokens <= 4_000
        assert 0 < len(reduced.ranges) < len(corpus.sources)
        assert reduced.corpus_hash == first.corpus_hash
        assert reduced.prompt_hash != first.prompt_hash


def answer(snapshot_id, source_id, line=1):
    return {
        "schemaVersion": "1.0", "snapshotIds": [snapshot_id], "summary": "Test fixture",
        "findings": [{
            "id": "fact", "statement": "Test statement", "status": "observed",
            "evidence": [{"sourceId": source_id, "startLine": line, "endLine": line}],
            "affectedNodeIds": [],
        }],
        "nodes": [], "edges": [], "alternatives": [], "missingEvidence": [],
    }


def test_validator_rejects_malformed_and_out_of_context_citations():
    one = make_source("snap", "a.txt", b"First\nLast", None)
    two = make_source("snap", "b.txt", b"Only", None)
    corpus = Corpus.ordered([one, two])
    prompt = prepare(Corpus.ordered([one]), "What is the first line?", ["snap"])
    assert validate_response(answer("snap", one.document.id), prompt, corpus)
    for source_id, line, match in (
        ("unknown", 1, "Unknown cited"),
        (one.document.id, 3, "range exceeds"),
        (two.document.id, 1, "outside the supplied context"),
    ):
        with pytest.raises(ValueError, match=match):
            validate_response(answer("snap", source_id, line), prompt, corpus)
    with pytest.raises(ValidationError):
        AnalysisResult.model_validate(answer("snap", one.document.id, 0))
    data = answer("snap", one.document.id)
    data["findings"][0]["evidence"][0]["startLine"] = 2
    with pytest.raises(ValidationError, match="after startLine"):
        AnalysisResult.model_validate(data)
    data = answer("snap", one.document.id)
    data["edges"] = [{
        "id": "dangling", "from": "absent", "to": "also-absent", "kind": "depends_on",
        "status": "inferred", "evidence": [],
    }]
    with pytest.raises(ValidationError, match="Dangling"):
        AnalysisResult.model_validate(data)


def test_exact_replay_match_only(tmp_path):
    source = make_source("snap", "a.txt", b"First", None)
    corpus = Corpus.ordered([source])
    prompt = prepare(corpus, "Original question", ["snap"])
    data = {
        "responseText": json.dumps(answer("snap", source.document.id)),
        "provenance": provenance(prompt, "live", utc_now(), 23, usage={"prompt_tokens": 42}),
    }
    file = tmp_path / f"{prompt.prompt_hash}.json"
    file.write_text(json.dumps(data), encoding="utf-8")
    result, origin = replay(tmp_path, prompt, corpus)
    assert result.summary == "Test fixture"
    assert origin["mode"] == "recorded" and origin["usage"] == {"prompt_tokens": 42}
    with pytest.raises(ReplayUnavailable):
        replay(tmp_path, prepare(corpus, "Changed question", ["snap"]), corpus)
    changed = Corpus.ordered([make_source("snap", "a.txt", b"Changed source", None)])
    with pytest.raises(ReplayUnavailable):
        replay(tmp_path, prepare(changed, "Original question", ["snap"]), changed)
    data["provenance"]["corpusHash"] = "wrong"
    file.write_text(json.dumps(data), encoding="utf-8")
    with pytest.raises(ReplayUnavailable, match="provenance"):
        replay(tmp_path, prompt, corpus)


def test_impact_endpoint_and_evidence(client, dataset):
    assert import_current(client, dataset).status_code == 201
    graph = Graph.model_validate(client.get(f"/api/snapshots/{CURRENT}/graph").json())
    assert any(edge.kind == "connected_to" and edge.evidence for edge in graph.edges)
    output = client.post("/api/impact", json={"snapshotId": CURRENT, "nodeId": "datastore:kelp-pulse-a"}).json()
    assert output["direct"] == ["container:press-proof"]
    assert output["resilient"] == ["container:press-reader"]
    assert output["unknown"] == ["container:press-mirror"]
    assert all(path["edgeIds"] for path in output["paths"])

    other_direction = client.post(
        "/api/impact", json={"snapshotId": CURRENT, "nodeId": "container:press-proof"},
    ).json()
    assert other_direction["direct"] == []


def test_impact_indirect_and_conflicting():
    builder = GraphBuilder()
    citation = SourceRef(sourceId="fixture", startLine=1, endLine=1)
    host = builder.node("host", "host", citation)
    vm = builder.node("vm", "vm", citation)
    service = builder.node("container", "service", citation)
    spare = builder.node("container", "spare", citation)
    switch = builder.node("switch", "fabric", citation)
    builder.edge(vm, host, "runs_on", citation)
    builder.edge(service, vm, "runs_on", citation)
    builder.edge(spare, host, "runs_on", citation, status="observed")
    builder.edge(spare, host, "runs_on", citation, status="inferred")
    builder.edge(switch, host, "connected_to", citation)
    output = impact(builder.graph(), "snap", host)
    assert output["direct"] == [vm]
    assert output["indirect"] == [service]
    assert output["unknown"] == [spare]
    assert len(output["paths"][1]["edgeIds"]) == 2


def test_different_seed_changes_evidence_locations(tmp_path, dataset):
    manifests = generate(tmp_path, "smoke", 5)
    original = dataset_corpus(dataset, [CURRENT])
    varied = dataset_corpus(tmp_path, [CURRENT])
    assert varied.hash == manifests[CURRENT]["corpusHash"] != original.hash
    assert parse_graph(varied).nodes

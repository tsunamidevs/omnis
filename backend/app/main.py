import json
import os
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .context import MAX_INPUT_TOKENS, ContextOverflow, Strategy, prepare
from .corpus import Corpus, ImportProblem, ingest
from .graph import impact, parse_graph
from .mock import mock_answer
from .models import Contract, Graph
from .providers import ReplayUnavailable, replay
from .store import SnapshotConflict, Store
from .validation import validate_citations


class ImportRequest(Contract):
    path: Annotated[str, Field(min_length=1, max_length=4096)]
    snapshotId: str | None = None
    observedAt: str | None = None


class ContextRequest(Contract):
    snapshotIds: Annotated[list[str], Field(min_length=1, max_length=2)]
    question: Annotated[str, Field(min_length=1, max_length=12_000)]
    sourceIds: list[str] | None = None
    strategy: Strategy = "full"
    maxInputTokens: Annotated[int, Field(ge=1, le=MAX_INPUT_TOKENS)] | None = None


class AnalysisRequest(ContextRequest):
    mode: Literal["mock", "recorded"] = "mock"


class ImpactRequest(Contract):
    snapshotId: str
    nodeId: str


def create_app(
    db_path: Path | None = None, recordings: Path | None = None, reports: Path | None = None,
):
    store = Store(db_path if db_path is not None else Path(os.getenv("OMNIS_DB", "var/omnis.sqlite3")))
    recordings = recordings if recordings is not None else Path(os.getenv("OMNIS_RECORDINGS", "fixtures/recorded"))
    reports = reports if reports is not None else Path(os.getenv("OMNIS_REPORTS", "benchmarks/results"))

    @asynccontextmanager
    async def lifespan(_app):
        store.setup()
        yield

    app = FastAPI(title="Omnis", version="1.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware, allow_origins=[
            "http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000",
        ],
        allow_methods=["GET", "POST"], allow_headers=["Content-Type"],
    )
    app.add_middleware(
        TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "[::1]", "testserver"],
    )

    def require_snapshot(snapshot_id: str, field: str = "manifest"):
        value = store.snapshot_value(snapshot_id, field)
        if value is None:
            raise HTTPException(404, f"Snapshot {snapshot_id} was not found")
        return value

    def request_context(request: ContextRequest):
        if len(set(request.snapshotIds)) != len(request.snapshotIds):
            raise HTTPException(422, "Snapshot IDs must be distinct")
        if not request.question.strip():
            raise HTTPException(422, "Enter a question")
        for snapshot_id in request.snapshotIds:
            require_snapshot(snapshot_id)
        corpus = store.sources(request.snapshotIds)
        if request.sourceIds is not None:
            selected = set(request.sourceIds)
            if not selected or selected - corpus.lookup.keys():
                raise HTTPException(422, "Select source IDs from the requested snapshots")
            corpus = Corpus.ordered(source for source in corpus.sources if source.document.id in selected)
        try:
            prompt = prepare(
                corpus, request.question, request.snapshotIds, request.strategy, request.maxInputTokens,
            )
        except ContextOverflow as exc:
            raise HTTPException(413, str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        return corpus, prompt

    @app.post("/api/snapshots/import", status_code=201)
    def import_snapshot(request: ImportRequest):
        path = Path(request.path)
        snapshot_id = request.snapshotId if request.snapshotId is not None else (
            path.stem if path.suffix.lower() == ".zip" else path.name
        )
        try:
            if request.observedAt is not None:
                observed = datetime.fromisoformat(request.observedAt)
                if observed.utcoffset() is None:
                    raise ValueError("observedAt must include a timezone")
            corpus = ingest(path, snapshot_id, request.observedAt)
            manifest = corpus.manifest(snapshot_id, request.observedAt)
            graph = parse_graph(corpus)
            validate_citations(graph, corpus)
            return store.save_snapshot(corpus, manifest, graph)
        except SnapshotConflict as exc:
            raise HTTPException(409, str(exc)) from exc
        except (ImportProblem, ValueError) as exc:
            raise HTTPException(422, str(exc)) from exc
        except OSError as exc:
            raise HTTPException(422, "Could not read the local snapshot") from exc

    @app.get("/api/snapshots")
    def list_snapshots():
        return {"snapshots": store.manifests()}

    @app.get("/api/snapshots/{snapshot_id}/manifest")
    def get_manifest(snapshot_id: str):
        return require_snapshot(snapshot_id)

    @app.get("/api/sources/{source_id}")
    def get_source(
        source_id: str,
        startLine: Annotated[int | None, Query(ge=1)] = None,
        endLine: Annotated[int | None, Query(ge=1)] = None,
    ):
        source = store.source(source_id)
        if source is None:
            raise HTTPException(404, "Source ID was not found")
        start = startLine if startLine is not None else 1
        end = endLine if endLine is not None else source.document.lineCount
        if (startLine is not None or endLine is not None) and (end < start or end > source.document.lineCount):
            raise HTTPException(416, f"Request an inclusive line range within 1–{source.document.lineCount}")
        return {
            "document": source.document.model_dump(),
            "lines": [{"lineNumber": number, "text": text}
                      for number, text in enumerate(source.lines[start - 1:end], start)],
        }

    @app.get("/api/snapshots/{snapshot_id}/graph")
    def get_graph(snapshot_id: str):
        return require_snapshot(snapshot_id, "graph")

    @app.post("/api/context/preview")
    def preview_context(request: ContextRequest):
        _, prompt = request_context(request)
        return prompt.preview()

    @app.post("/api/analyses", status_code=201)
    def create_analysis(request: AnalysisRequest):
        corpus, prompt = request_context(request)
        try:
            if request.mode == "recorded":
                result, origin = replay(recordings, prompt, corpus)
            else:
                result, origin = mock_answer(request.question, prompt, corpus)
        except ReplayUnavailable as exc:
            raise HTTPException(404, str(exc)) from exc
        except (ValueError, KeyError, TypeError, OSError) as exc:
            raise HTTPException(422, "Analysis response failed validation") from exc
        run = {"id": uuid4().hex, "result": result.model_dump(by_alias=True), "provenance": origin}
        store.save_analysis(run)
        return run

    @app.get("/api/analyses/{run_id}")
    def get_analysis(run_id: str):
        run = store.analysis(run_id)
        if run is None:
            raise HTTPException(404, "Analysis run was not found")
        return run

    @app.post("/api/impact")
    def create_impact(request: ImpactRequest):
        graph = Graph.model_validate(require_snapshot(request.snapshotId, "graph"))
        try:
            return impact(graph, request.snapshotId, request.nodeId)
        except ValueError as exc:
            raise HTTPException(404, str(exc)) from exc

    @app.get("/api/benchmarks")
    def get_benchmarks():
        saved = []
        for path in sorted(reports.glob("*.json")):
            try:
                report = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if isinstance(report, dict) and report.get("schemaVersion") == "1.0" and isinstance(report.get("runs"), list):
                saved.append(report)
        return {"reports": saved}

    return app


app = create_app()

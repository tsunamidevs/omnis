"""Plan and run the Omnis benchmark against a generated dataset."""

import argparse
import json
import re
from tempfile import NamedTemporaryFile
from urllib.error import HTTPError
from pathlib import Path
from time import perf_counter

from backend.app.context import BASELINE_INPUT_TOKENS, MAX_INPUT_TOKENS, MAX_OUTPUT_TOKENS, MODEL, REASONING_EFFORT, prepare
from backend.app.corpus import Corpus, ingest
from backend.app.graph import impact, parse_graph
from backend.app.mock import mock_answer
from backend.app.models import AnalysisResult, Finding
from backend.app.providers import (
    decode_response, live_payload, provenance, replay, request_live, utc_now,
    validate_live_window, validate_response,
)
from backend.app.validation import validate_citations
from benchmarks.scoring import score

STRATEGIES = ("full", "retrieval", "limited", "graph")
DEFAULT_RECORDINGS = Path("fixtures/recorded")
MAX_REQUEST_BYTES = 32 * 1024**2


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, value, exclusive=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(value, indent=2, ensure_ascii=False) + "\n"
    if exclusive:
        with path.open("x", encoding="utf-8", newline="\n") as stream:
            stream.write(text)
        return
    with NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temporary = Path(stream.name)
    try:
        temporary.write_text(text, encoding="utf-8", newline="\n")
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def dataset_corpus(root, snapshot_ids):
    sources = []
    for snapshot_id in snapshot_ids:
        manifest = read_json(root / "manifests" / f"{snapshot_id}.json")
        corpus = ingest(root / "snapshots" / snapshot_id, snapshot_id, manifest["observedAt"])
        if corpus.hash != manifest["corpusHash"]:
            raise ValueError(f"Snapshot {snapshot_id} does not match its generated manifest")
        sources.extend(corpus.sources)
    return Corpus.ordered(sources)


def graph_answer(corpus, case):
    snapshot_id = case["snapshotIds"][0]
    graph = parse_graph(corpus)
    output = impact(graph, snapshot_id, case["targetNodeId"])
    affected = [*output["direct"], *output["indirect"]]
    nodes = {node.id: node for node in graph.nodes}
    findings = []
    evidence_edges = {}
    for index, (node_ids, phrase, status) in enumerate((
        (affected, "depends on", "observed"),
        (output["resilient"], "has an alternate dependency for", "observed"),
        (output["unknown"], "has an unverified dependency on", "unknown"),
    )):
        for node_id in node_ids:
            edges = [edge for edge in graph.edges if edge.source == node_id and edge.kind == "uses_storage"]
            evidence_edges.update({edge.id: edge for edge in edges})
            if index == 1:
                alternatives = [edge.to for edge in edges if edge.to != case["targetNodeId"]]
                statement = f"{nodes[node_id].label} {phrase} {case['targetNodeId']}: {', '.join(alternatives)}."
            else:
                statement = f"{nodes[node_id].label} {phrase} {case['targetNodeId']}."
            findings.append(Finding(
                id=node_id, statement=statement, status=status if edges else "unknown",
                evidence=[ref for edge in edges for ref in edge.evidence],
                affectedNodeIds=[node_id] if index == 0 else [],
            ))
    endpoints = {node for edge in evidence_edges.values() for node in (edge.source, edge.to)}
    return AnalysisResult(
        schemaVersion="1.0", snapshotIds=[snapshot_id],
        summary="Impact computed from documented dependency relationships.",
        findings=findings, nodes=[nodes[node_id] for node_id in sorted(endpoints)],
        edges=list(evidence_edges.values()), alternatives=[],
        missingEvidence=["Dependencies marked unverified"] if output["unknown"] else [],
    )


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("--case", action="append", dest="case_ids")
    parser.add_argument("--strategy", choices=STRATEGIES, action="append", dest="strategies")
    parser.add_argument("--provider", choices=("mock", "recorded"), default="mock")
    parser.add_argument("--plan", action="store_true")
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--max-requests", type=int)
    parser.add_argument("--max-input-tokens", type=int)
    parser.add_argument("--max-request-bytes", type=int, default=MAX_REQUEST_BYTES)
    parser.add_argument("--baseline-budget", type=int, default=BASELINE_INPUT_TOKENS)
    parser.add_argument("--recordings", type=Path, default=DEFAULT_RECORDINGS)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    if args.plan and args.live:
        parser.error("--plan is an offline operation")
    if args.live:
        if args.provider != "mock" or not args.max_requests or not args.max_input_tokens or not args.report:
            parser.error("--live requires --max-requests, --max-input-tokens and --report")
        if args.max_requests < 1 or args.max_input_tokens < 1:
            parser.error("Live request and input limits must be positive")
        try:
            validate_live_window()
        except ValueError as exc:
            parser.error(str(exc))
    if not 1 <= args.max_request_bytes <= MAX_REQUEST_BYTES:
        parser.error(f"Request body ceiling must be between 1 and {MAX_REQUEST_BYTES} bytes")
    if not 1 <= args.baseline_budget <= MAX_INPUT_TOKENS:
        parser.error(f"Baseline budget must be between 1 and {MAX_INPUT_TOKENS} tokens")
    return parser, args


def plan_jobs(parser, args, questions):
    case_ids = args.case_ids or list(questions)
    strategies = args.strategies or STRATEGIES
    if len(set(case_ids)) != len(case_ids) or len(set(strategies)) != len(strategies):
        parser.error("Pass each case and strategy only once")
    if unknown := set(case_ids) - questions.keys():
        parser.error(f"Unknown cases: {', '.join(sorted(unknown))}")
    planned_requests = len(case_ids) * sum(strategy != "graph" for strategy in strategies)
    if args.live and not 1 <= planned_requests <= args.max_requests:
        parser.error(f"Plan has {planned_requests} live requests; maximum is {args.max_requests}")
    cached = {}
    jobs = []
    for case_id in case_ids:
        case = questions[case_id]
        snapshot_ids = tuple(case["snapshotIds"])
        if snapshot_ids not in cached:
            cached[snapshot_ids] = dataset_corpus(args.dataset, snapshot_ids)
        corpus = cached[snapshot_ids]
        for strategy in strategies:
            prompt = None
            if strategy != "graph":
                ceiling = args.max_input_tokens
                budget = ceiling if strategy == "full" else min(
                    ceiling or MAX_INPUT_TOKENS, args.baseline_budget,
                )
                prompt = prepare(corpus, case["question"], list(snapshot_ids), strategy, budget)
                if args.live:
                    if (args.recordings / f"{prompt.prompt_hash}.json").exists():
                        parser.error(f"A recording for {case_id}/{strategy} already exists; use recorded replay")
                    payload_size = len(live_payload(prompt))
                    if payload_size > args.max_request_bytes:
                        parser.error(f"{case_id}/{strategy} has a {payload_size:,}-byte JSON body; limit is {args.max_request_bytes:,}")
            jobs.append((case_id, case, corpus, strategy, prompt))
    return jobs


def main():
    parser, args = arguments()
    questions = read_json(args.dataset / "questions.json")
    dataset = read_json(args.dataset / "dataset.json")
    try:
        jobs = plan_jobs(parser, args, questions)
    except (ValueError, OSError) as exc:
        parser.error(str(exc))

    if args.plan:
        for case_id, _, corpus, strategy, prompt in jobs:
            print(json.dumps({
                **dataset, "caseId": case_id, "strategy": strategy,
                "estimatedInputTokens": prompt.estimated_input_tokens if prompt else 0,
                "estimatedPayloadBytes": len(live_payload(prompt)) if prompt else 0,
                "corpusHash": corpus.hash, "promptHash": prompt.prompt_hash if prompt else None,
            }))
        return 0

    key = read_json(args.dataset / "evaluator" / "answer-key.json")
    mode = "live" if args.live else args.provider
    report = {
        "schemaVersion": "1.0", **dataset, "providerMode": mode, "evaluationVersion": key["evaluationVersion"],
        "settings": {"modelId": MODEL, "maxOutputTokens": MAX_OUTPUT_TOKENS,
                     "reasoningEffort": REASONING_EFFORT, "baselineBudget": args.baseline_budget},
        "runs": [],
    }
    if args.report:
        write_json(args.report, report, exclusive=True)
    live_failed = False
    for case_id, case, corpus, strategy, prompt in jobs:
        row = {
            "caseId": case_id, "strategy": strategy, "status": "unrun",
            "provenance": None, "scores": None, "result": None, "error": None,
            "modelCalls": 0,
        }
        report["runs"].append(row)
        if strategy == "graph" and "targetNodeId" not in case:
            row["status"] = "not_applicable"
        elif live_failed and strategy != "graph":
            row["error"] = "Skipped after a live request failure"
        else:
            started_at, started = utc_now(), perf_counter()
            response_saved = False
            try:
                if strategy == "graph":
                    result = graph_answer(corpus, case)
                    validate_citations(result, corpus)
                    row["provenance"] = {
                        "provider": "local", "mode": "graph", "strategy": "graph", "modelId": None,
                        "selectedSources": list(corpus.lookup), "promptVersion": None, "usage": None,
                        "corpusHash": corpus.hash, "promptHash": None, "estimatedInputTokens": 0,
                        "requestedAt": started_at, "elapsedMs": round((perf_counter() - started) * 1000),
                    }
                elif args.live:
                    # Reserve the recording name before submission so concurrent processes cannot duplicate a request.
                    file = args.recordings / f"{prompt.prompt_hash}.json"
                    write_json(file, {"status": "pending"}, exclusive=True)
                    row["modelCalls"] = 1
                    response, row["provenance"] = request_live(prompt, args.max_request_bytes)
                    write_json(file, {
                        "schemaVersion": "1.0", "provenance": row["provenance"],
                        "responseText": response, "caseId": case_id, **dataset,
                        "settings": report["settings"],
                    })
                    response_saved = True
                    result = validate_response(decode_response(response), prompt, corpus)
                elif mode == "recorded":
                    result, row["provenance"] = replay(args.recordings, prompt, corpus)
                else:
                    result, row["provenance"] = mock_answer(case["question"], prompt, corpus)
                row["result"] = result.model_dump(by_alias=True, exclude_none=True)
                row["scores"] = score(result, key["cases"][case_id])
                row["status"] = "ok"
            except Exception as exc:
                row["status"] = "error"
                if response_saved:
                    row["error"] = f"Recorded response failed validation or scoring ({type(exc).__name__})"
                elif args.live and strategy != "graph":
                    # Provider details and response text are retained locally. Reports avoid
                    # echoing transport exceptions, which can contain environment-specific data.
                    shared_http_code = re.match(r"HTTP (\d{3}):", str(exc))
                    http_code = exc.code if isinstance(exc, HTTPError) else (
                        shared_http_code[1] if shared_http_code else None
                    )
                    row["error"] = f"Live operation failed ({type(exc).__name__})"
                    if http_code is not None:
                        row["error"] += f" with HTTP {http_code}"
                    live_failed = True
                else:
                    row["error"] = str(exc)
                if prompt is not None and row["provenance"] is None:
                    row["provenance"] = provenance(
                        prompt, mode, started_at, round((perf_counter() - started) * 1000),
                    )
        if args.report:
            write_json(args.report, report)
        summary = {field: row[field] for field in ("caseId", "strategy", "status", "error")}
        print(json.dumps(summary), flush=True)
    return int(any(row["status"] == "error" for row in report["runs"]))


if __name__ == "__main__":
    raise SystemExit(main())

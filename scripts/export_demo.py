"""Build the committed recorded demo bundle from a generated dataset and reports.

Usage (from the repository root, with the project virtual environment):

    python scripts/export_demo.py
    python scripts/export_demo.py --dataset .brief/mereglass-1m \\
        --reports .brief/reports --recordings .brief/recordings \\
        --output fixtures/recorded/bundle.json --max-bytes 5242880

The generated dataset, recordings and reports live under the git-ignored
``.brief`` directory. The output bundle is committed so a fresh clone can run
the dashboard with no credentials. Only cited source ranges (with a little
context) are copied out of the corpus; the evaluator answer key is never read.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict, deque
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.corpus import ingest  # noqa: E402
from backend.app.graph import parse_graph  # noqa: E402

CASE_NAMES = {
    "interruption": "Cross-system service interruption",
    "drift": "Historical configuration drift",
    "maintenance": "Maintenance impact",
    "ambiguous": "Ambiguous failure",
    "inventory": "Aggregate inventory",
}
STRATEGY_LABELS = {
    "full": "Full context",
    "retrieval": "Retrieval baseline",
    "limited": "Limited context",
    "graph": "Deterministic graph",
}
STRATEGY_ORDER = ("full", "retrieval", "limited", "graph")
CONTEXT_LINES = 3


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, value) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n"
    path.write_text(text, encoding="utf-8", newline="\n")
    return len(text.encode("utf-8"))


def assign_sites(graph, sources) -> list[dict]:
    """Give every node a site: nearest site in the graph, then its source path."""
    site_nodes = [node for node in graph.nodes if node.kind == "site"]
    adjacency: dict[str, set[str]] = defaultdict(set)
    for edge in graph.edges:
        adjacency[edge.source].add(edge.to)
        adjacency[edge.to].add(edge.source)

    nearest: dict[str, str] = {}
    queue: deque[str] = deque()
    for node in site_nodes:
        nearest[node.id] = node.label
        queue.append(node.id)
    while queue:
        current = queue.popleft()
        for neighbor in adjacency[current]:
            if neighbor not in nearest:
                nearest[neighbor] = nearest[current]
                queue.append(neighbor)

    site_names = {node.label for node in site_nodes}
    counts: dict[str, int] = defaultdict(int)
    for node in graph.nodes:
        site = nearest.get(node.id)
        if site is None:
            for ref in node.evidence:
                source = sources.get(ref.sourceId)
                if source is None:
                    continue
                path = source.document.relativePath.lower()
                match = next((name for name in sorted(site_names) if name in path), None)
                if match:
                    site = match
                    break
        site = site or "unassigned"
        node.attributes["site"] = site
        node.attributes["siteName"] = site.title() if site != "unassigned" else "Unassigned"
        counts[site] += 1
    return [
        {"id": f"site:{site}", "name": site.title(), "nodeCount": count}
        for site, count in sorted(counts.items())
    ]


def source_lookup(corpus):
    return {source.document.id: source for source in corpus.sources}


def collect_excerpts(runs, sources, context: int = CONTEXT_LINES) -> dict:
    ranges: dict[str, list[tuple[int, int]]] = defaultdict(list)
    for run in runs:
        result = run.get("result") or {}
        for finding in result.get("findings") or []:
            for ref in finding.get("evidence") or []:
                source = sources.get(ref.get("sourceId"))
                if source is None:
                    continue
                start = max(1, int(ref["startLine"]) - context)
                end = min(len(source.lines), int(ref["endLine"]) + context)
                if end >= start:
                    ranges[ref["sourceId"]].append((start, end))

    excerpts: dict[str, list[dict]] = {}
    for source_id, spans in ranges.items():
        source = sources[source_id]
        merged: list[list[int]] = []
        for start, end in sorted(spans):
            if merged and start <= merged[-1][1] + 1:
                merged[-1][1] = max(merged[-1][1], end)
            else:
                merged.append([start, end])
        excerpts[source_id] = [
            {
                "startLine": start,
                "endLine": end,
                "lines": source.lines[start - 1:end],
            }
            for start, end in merged
        ]
    return excerpts


def slim_provenance(provenance: dict | None, mode: str | None = None) -> dict | None:
    if not isinstance(provenance, dict):
        return None
    selected = provenance.get("selectedSources") or []
    return {
        "provider": provenance.get("provider"),
        "modelId": provenance.get("modelId"),
        "mode": mode or provenance.get("mode"),
        "strategy": provenance.get("strategy"),
        "corpusHash": provenance.get("corpusHash"),
        "promptHash": provenance.get("promptHash"),
        "promptVersion": provenance.get("promptVersion"),
        "requestedAt": provenance.get("requestedAt"),
        "elapsedMs": provenance.get("elapsedMs"),
        "estimatedInputTokens": provenance.get("estimatedInputTokens"),
        "selectedSourceCount": len(selected),
        "usage": provenance.get("usage"),
    }


def load_reports(reports_dir: Path) -> list[dict]:
    reports = []
    for path in sorted(reports_dir.glob("*.json")):
        try:
            report = read_json(path)
        except (OSError, ValueError):
            continue
        if not isinstance(report, dict) or report.get("schemaVersion") != "1.0":
            continue
        if not isinstance(report.get("runs"), list):
            continue
        reports.append({"reportId": path.stem, **report})
    return reports


def genuine_1m_runs(reports: list[dict]) -> dict[str, dict[str, dict]]:
    """Pick genuine 1M seed-1701 runs, one per case and strategy."""
    chosen: dict[str, dict[str, dict]] = defaultdict(dict)
    # Prefer the recorded replay report (re-scored), then live reports.
    ordered = sorted(
        reports,
        key=lambda report: (report.get("providerMode") != "recorded", report["reportId"]),
    )
    for report in ordered:
        if report.get("seed") != 1701 or report.get("tier") != "1m":
            continue
        if report.get("providerMode") not in {"live", "recorded"}:
            continue
        for run in report["runs"]:
            if run.get("status") != "ok" or not run.get("result"):
                continue
            case_id = run.get("caseId")
            strategy = run.get("strategy")
            if case_id not in CASE_NAMES or strategy not in STRATEGY_LABELS:
                continue
            if strategy in chosen[case_id]:
                continue
            chosen[case_id][strategy] = run
    return chosen


def build_bundle(dataset: Path, reports_dir: Path, recordings_dir: Path) -> dict:
    dataset_info = read_json(dataset / "dataset.json")
    questions = read_json(dataset / "questions.json")
    manifests_dir = dataset / "manifests"
    manifest_paths = sorted(manifests_dir.glob("*.json"))
    manifests = {path.stem: read_json(path) for path in manifest_paths}
    current_id = max(manifests, key=lambda key: manifests[key]["observedAt"])
    current = manifests[current_id]

    corpus = ingest(
        dataset / "snapshots" / current_id, current_id, current["observedAt"],
    )
    if corpus.hash != current["corpusHash"]:
        raise SystemExit(f"{current_id} does not match its generated manifest")
    graph = parse_graph(corpus)
    sources = source_lookup(corpus)
    current_source_ids = set(sources)
    sites = assign_sites(graph, sources)
    # Cases such as drift cite the historical snapshot too, so excerpts need
    # every source that a recorded run can reference.
    for snapshot_id, manifest in manifests.items():
        if snapshot_id == current_id:
            continue
        historical = ingest(
            dataset / "snapshots" / snapshot_id, snapshot_id, manifest["observedAt"],
        )
        for source in historical.sources:
            sources.setdefault(source.document.id, source)

    reports = load_reports(reports_dir)
    chosen = genuine_1m_runs(reports)
    if not chosen:
        raise SystemExit("No genuine 1M seed-1701 runs were found in the reports")

    cases = []
    all_runs = []
    for case_id, question in questions.items():
        runs = []
        for strategy in STRATEGY_ORDER:
            run = chosen.get(case_id, {}).get(strategy)
            if run is None:
                continue
            all_runs.append(run)
            runs.append({
                "strategy": strategy,
                "label": STRATEGY_LABELS[strategy],
                "result": run["result"],
                "provenance": slim_provenance(run.get("provenance"), mode="recorded"),
                "scores": run.get("scores"),
            })
        if runs:
            cases.append({
                "id": case_id,
                "name": CASE_NAMES.get(case_id, case_id),
                "question": question["question"],
                "snapshotIds": question["snapshotIds"],
                "runs": runs,
            })

    snapshots = []
    for snapshot_id, manifest in sorted(
        manifests.items(), key=lambda item: item[1]["observedAt"],
    ):
        snapshots.append({
            "id": snapshot_id,
            "workspaceId": "ws-mereglass",
            "label": f"Mereglass {snapshot_id[-10:]}",
            "createdAt": manifest["observedAt"],
            "sourceCount": len(manifest["sources"]),
            "estimatedTokens": manifest["estimatedTokens"],
            "note": "Current snapshot" if snapshot_id == current_id else "Historical snapshot for drift comparison",
        })

    report_summaries = []
    for report in reports:
        if report.get("providerMode") not in {"live", "recorded"} or not report["runs"]:
            continue
        report_summaries.append({
            "reportId": report["reportId"],
            "seed": report.get("seed"),
            "tier": report.get("tier"),
            "providerMode": report.get("providerMode"),
            "evaluationVersion": report.get("evaluationVersion"),
            "settings": report.get("settings"),
            "runs": [
                {
                    "caseId": run.get("caseId"),
                    "strategy": run.get("strategy"),
                    "status": run.get("status"),
                    "scores": run.get("scores"),
                    "provenance": slim_provenance(run.get("provenance")),
                    "error": run.get("error"),
                }
                for run in report["runs"]
            ],
        })

    return {
        "schemaVersion": "1.0",
        "kind": "recorded",
        "dataset": {"name": "mereglass", **dataset_info},
        "workspace": {
            "id": "ws-mereglass",
            "name": "Mereglass Cooperative",
            "description": "Fictional multi-site environment. Recorded model runs are replayed, clearly labelled.",
        },
        "snapshots": snapshots,
        "activeSnapshotId": current_id,
        "corpusHash": current["corpusHash"],
        "manifest": current,
        "additionalSources": [
            sources[source_id].document.model_dump()
            for source_id in sorted(sources)
            if source_id not in current_source_ids
        ],
        "sites": sites,
        "graph": {
            "nodes": [node.model_dump() for node in graph.nodes],
            "edges": [edge.model_dump(by_alias=True) for edge in graph.edges],
        },
        "cases": cases,
        "excerpts": collect_excerpts(all_runs, sources),
        "reports": report_summaries,
        "recordingsAvailable": recordings_dir.is_dir(),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=ROOT / ".brief" / "mereglass-1m")
    parser.add_argument("--reports", type=Path, default=ROOT / ".brief" / "reports")
    parser.add_argument("--recordings", type=Path, default=ROOT / ".brief" / "recordings")
    parser.add_argument("--output", type=Path, default=ROOT / "fixtures" / "recorded" / "bundle.json")
    parser.add_argument("--max-bytes", type=int, default=5 * 1024 * 1024)
    args = parser.parse_args()

    bundle = build_bundle(args.dataset, args.reports, args.recordings)
    size = write_json(args.output, bundle)
    cases = ", ".join(f"{case['id']} ({len(case['runs'])} runs)" for case in bundle["cases"])
    print(f"wrote {args.output} ({size / 1024 / 1024:.2f} MB)")
    print(f"cases: {cases}")
    print(f"reports: {len(bundle['reports'])}, excerpts: {len(bundle['excerpts'])} sources")
    if size > args.max_bytes:
        print(f"bundle exceeds the {args.max_bytes} byte limit", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""Print a Markdown table of every recorded benchmark report in a folder.

Usage: python -m benchmarks.summarize benchmarks/results/reports
"""
from __future__ import annotations

import json
import sys
from pathlib import Path


def fmt(value: object) -> str:
    if value is None:
        return "-"
    if value is True:
        return "yes"
    if value is False:
        return "no"
    if isinstance(value, float):
        return f"{value:.2f}"
    return str(value)


def main(folder: str) -> None:
    print("| dataset | case | strategy | status | root cause (regex) | facts | evidence coverage | citations valid | abstention ok | prompt tokens | seconds |")
    print("|---|---|---|---|---|---|---|---|---|---|---|")
    for path in sorted(Path(folder).glob("recorded-*.json")):
        name = path.stem.removeprefix("recorded-")
        dataset, _, case = name.rpartition("-") if not name.endswith("-limited") else (name.rsplit("-", 2)[0], "", "interruption")
        report = json.loads(path.read_text(encoding="utf-8"))
        for run in report["runs"]:
            scores = run.get("scores") or {}
            prov = run.get("provenance") or {}
            usage = prov.get("usage") or {}
            seconds = prov.get("elapsedMs")
            print("| " + " | ".join([
                dataset,
                run["caseId"].split("-")[-1] if "-" in run["caseId"] else run["caseId"],
                run["strategy"],
                run["status"],
                fmt(scores.get("rootCauseCorrect")),
                fmt(scores.get("requiredFactsRecovered")),
                fmt(scores.get("expectedEvidenceCoverage")),
                fmt(scores.get("citationValidity")),
                fmt(scores.get("abstentionCorrect")),
                f"{usage['prompt_tokens']:,}" if usage.get("prompt_tokens") else "-",
                f"{seconds / 1000:.0f}" if seconds else "-",
            ]) + " |")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "benchmarks/results/reports")

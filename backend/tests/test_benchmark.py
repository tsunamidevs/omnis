import json
import subprocess
import sys

from datasets.generator.generate import generate


def test_benchmark_smoke_and_live_gates(tmp_path, monkeypatch):
    dataset = tmp_path / "dataset"
    generate(dataset, "smoke", 1701)
    report = tmp_path / "report.json"
    monkeypatch.delenv("OMNIS_CONFIRMED_NO_CHARGE", raising=False)
    script = [sys.executable, "-m", "benchmarks.run", str(dataset)]
    completed = subprocess.run([*script, "--report", str(report)], capture_output=True, check=True)
    assert completed.returncode == 0
    results = json.loads(report.read_text(encoding="utf-8"))
    assert results["providerMode"] == "mock"
    assert len(results["runs"]) == 20
    assert sum(run["status"] == "ok" for run in results["runs"]) == 16
    assert all(run["modelCalls"] == 0 for run in results["runs"])
    ambiguous = next(run for run in results["runs"] if run["caseId"] == "ambiguous" and run["strategy"] == "full")
    assert ambiguous["scores"]["abstentionCorrect"]
    graph = next(run for run in results["runs"] if run["strategy"] == "graph" and run["status"] == "ok")
    assert graph["scores"]["requiredEdgeRecall"] == 1.0
    assert graph["scores"]["requiredEdgePrecision"] == 1.0
    run_without_approval = subprocess.run(
        [*script, "--live", "--max-requests", "1", "--max-input-tokens", "128000",
         "--report", str(tmp_path / "never-written.json")],
        capture_output=True,
    )
    assert run_without_approval.returncode == 2
    assert not (tmp_path / "never-written.json").exists()

from datetime import datetime, timezone
from pathlib import PurePosixPath
from time import perf_counter

from .context import Prompt
from .corpus import Corpus
from .models import AnalysisResult, Finding, SourceRef
from .providers import provenance, validate_response

SCENARIOS = {
    "Why did Quill Archive": (
        "Quill Archive lost access after VLAN 176 was removed from uplink M4.",
        ["Storage-side failure independent of the switch change"],
        ["An end-to-end capture taken during the timeout"],
        (
            ("change", "VLAN 176 was removed during CHG-214 at 01:55.", ("bracken-change.md", "bracken-sw.cfg")),
            ("storage", "Aurora serves opal-vault through the storage VLAN.", ("opal.pbs", "bracken.zone")),
            ("verifier", "Quill reads the mounted export and was deferred after the namespace ETIMEDOUT.",
             ("quill.compose.yaml", "aurora-notes.md", "bracken-vault.log")),
        ),
        "container:quill-verifier",
    ),
    "Which operational setting drifted": (
        "Glyph's overnight timer moved from 02:35 UTC to 03:35 UTC.",
        [], [],
        (
            ("timer", "The schedule changed from 02:35 UTC to 03:35 UTC.", ("glyph.timer", "glyph.timer")),
            ("workload", "The exported VM is 217, glyph-ledger.", ("glyph-overnight.service", "glyph.pve")),
        ),
        "vm:kelp:217",
    ),
    "What happens to publishing services": (
        "Press Proof depends on Pulse A. Press Reader has a second copy.",
        [], ["Press Mirror's live storage dependencies"],
        (
            ("proof", "press-proof depends on kelp-pulse-a.", ("kelp-publish.compose.yaml", "pulse.pbs")),
            ("reader", "press-reader can read kelp-pulse-b, which passed a recent read probe.",
             ("kelp-publish.compose.yaml", "pulse-check.log")),
            ("mirror", "press-mirror dependencies remain unverified.", ("kelp-publish.compose.yaml", "press-runbook.md")),
        ),
        "container:press-proof",
    ),
    "What caused the Slate Folio": (
        "The cause of the Slate Folio timeouts is unknown.",
        ["DNS resolution delay", "An unhealthy upstream pool"],
        ["Resolver query logs and upstream health samples from the incident"],
        (
            ("timeout", "The folio log records an upstream timeout.", ("folio.log",)),
            ("resolution", "A name lookup must complete before the upstream can be reached.",
             ("slate-router.uci", "folio.service")),
            ("telemetry", "Resolver and upstream health samples are missing for the incident window.", ("slate-monitor.md",)),
        ),
        "application:slate-folio",
    ),
    "Across Bracken, Kelp, and Slate": (
        "Bracken 2, Kelp 3, Slate 1. Combined total 6 active Fern Trial ingest appliances.",
        [], [],
        (
            ("bracken", "Bracken has 2 active ingest appliances.", ("bracken-register.csv",)),
            ("kelp", "Kelp has 3 active ingest appliances.", ("kelp-register.json",)),
            ("slate", "Slate has 1 active ingest appliance.", ("slate-register.md",)),
        ),
        None,
    ),
}


def mock_answer(question: str, prompt: Prompt, corpus: Corpus):
    started_at = datetime.now(timezone.utc).isoformat()
    started = perf_counter()
    visible = {}
    for source_id, ranges in prompt.ranges.items():
        source = corpus.lookup[source_id]
        if ranges:
            name = PurePosixPath(source.document.relativePath).name
            visible.setdefault(name, []).append(SourceRef(
                sourceId=source_id, startLine=ranges[0][0], endLine=ranges[0][1],
            ))

    summary = "No matching local fixture covers this question and the displayed evidence."
    findings = []
    missing = ["A matching offline result"]
    alternatives = []
    for prefix, (conclusion, hypotheses, gaps, observations, affected) in SCENARIOS.items():
        if not question.startswith(prefix):
            continue
        expected_sources = {file for _, _, files in observations for file in files}
        # A similarly named file in an unrelated corpus does not activate a scenario.
        if not all(snapshot.startswith("mereglass-") for snapshot in prompt.snapshot_ids):
            break
        for finding_id, statement, files in observations:
            if any(len(visible.get(file, [])) < files.count(file) for file in files):
                continue
            citations = [reference for file in dict.fromkeys(files) for reference in visible[file][:files.count(file)]]
            findings.append(Finding(
                id=finding_id, statement=statement, status="inferred", evidence=citations,
                affectedNodeIds=[affected] if affected and (
                    finding_id in {"verifier", "workload", "proof", "timeout"}
                ) else [],
            ))
        if len(findings) == len(observations) and expected_sources <= visible.keys():
            summary, alternatives, missing = conclusion, hypotheses, gaps
        else:
            summary = "The local fixture cannot establish a conclusion from the supplied context."
            missing = ["One or more source documents required by the mock scenario"]
        break

    result = AnalysisResult(
        schemaVersion="1.0", snapshotIds=prompt.snapshot_ids, summary=summary, findings=findings,
        nodes=[], edges=[], alternatives=alternatives, missingEvidence=missing,
    )
    return validate_response(result.model_dump(by_alias=True), prompt, corpus), provenance(
        prompt, "mock", started_at, round((perf_counter() - started) * 1000),
    )

import re

from backend.app.models import AnalysisResult
from backend.app.validation import references

FLAGS = re.IGNORECASE | re.DOTALL
ABSTENTION = (
    r"\b(?:unknown|undetermined|insufficient|cannot determine|cannot establish|"
    r"can't determine|not established|unable to determine|inconclusive)\b"
)

SCORER_VERSION = "1.2"


def node_name(node_id: str) -> str:
    return node_id.split(":", 1)[-1].strip().lower()


def score(result: AnalysisResult, key: dict) -> dict:
    statements = "\n".join([result.summary, *(finding.statement for finding in result.findings)])
    strict_actual = {node for finding in result.findings for node in finding.affectedNodeIds}
    strict_expected = set(key["affectedNodeIds"])
    # Models do not see the evaluator's node-kind prefixes, so affected systems are matched by name
    # ("service:quill-verifier" matches "container:quill-verifier"). The strict ID match is reported too.
    actual_nodes = {node_name(node) for node in strict_actual}
    expected_nodes = {node_name(node) for node in strict_expected}
    shared_nodes = actual_nodes & expected_nodes
    citations = list(references(result))
    facts = {}
    supported = {}

    for fact in key["facts"]:
        facts[fact["id"]] = bool(re.search(fact["pattern"], statements, FLAGS))
        # Compare expected evidence source IDs and line overlap independently of wording.
        supported[fact["id"]] = all(
            any(
                ref.sourceId == expected["sourceId"]
                and ref.startLine <= expected["endLine"] and expected["startLine"] <= ref.endLine
                for ref in citations
            )
            for expected in fact["evidence"]
        )

    root_pattern = key["rootCausePattern"]
    actual_edges = {(edge.source, edge.to, edge.kind) for edge in result.edges}
    expected_edges = {tuple(edge) for edge in key.get("edges", [])}
    return {
        "rootCauseCorrect": bool(re.search(root_pattern, result.summary, FLAGS)) if root_pattern else None,
        "facts": facts, "requiredFactsRecovered": sum(facts.values()) / len(facts),
        "affectedServicePrecision": len(shared_nodes) / len(actual_nodes) if actual_nodes else float(not expected_nodes),
        "affectedServiceRecall": len(shared_nodes) / len(expected_nodes) if expected_nodes else float(not actual_nodes),
        "affectedServicePrecisionStrict": len(strict_actual & strict_expected) / len(strict_actual) if strict_actual else float(not strict_expected),
        "affectedServiceRecallStrict": len(strict_actual & strict_expected) / len(strict_expected) if strict_expected else float(not strict_actual),
        "scorerVersion": SCORER_VERSION,
        "requiredEdgePrecision": (len(actual_edges & expected_edges) / len(actual_edges) if actual_edges else 0.0)
        if expected_edges else None,
        "requiredEdgeRecall": len(actual_edges & expected_edges) / len(expected_edges) if expected_edges else None,
        "citationValidity": 1.0 if citations else None, "citationCount": len(citations),
        "expectedEvidenceCoverage": sum(supported.values()) / len(supported), "evidenceByFact": supported,
        "abstentionExpected": key.get("abstain", False),
        "abstained": bool(re.search(ABSTENTION, result.summary, FLAGS)),
        "abstentionCorrect": bool(re.search(ABSTENTION, result.summary, FLAGS)) == key.get("abstain", False),
    }

from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True, strict=True)


class SourceRef(Contract):
    sourceId: str
    startLine: Annotated[int, Field(ge=1)]
    endLine: Annotated[int, Field(ge=1)]

    @model_validator(mode="after")
    def ordered(self) -> Self:
        if self.endLine < self.startLine:
            raise ValueError("endLine must be on or after startLine")
        return self


class SourceDocument(Contract):
    id: str
    snapshotId: str
    relativePath: str
    kind: str
    sha256: str
    byteCount: int
    lineCount: int
    estimatedTokens: int
    observedAt: str | None = None


class InfraNode(Contract):
    id: str
    kind: str
    label: str
    attributes: dict[str, object]
    evidence: list[SourceRef]


class InfraEdge(Contract):
    id: str
    source: str = Field(alias="from")
    to: str
    kind: str
    status: Literal["observed", "inferred", "conflicting"]
    evidence: list[SourceRef]
    notes: str | None = None


class Graph(Contract):
    nodes: list[InfraNode]
    edges: list[InfraEdge]

    @model_validator(mode="after")
    def check_graph(self) -> Self:
        node_ids = {node.id for node in self.nodes}
        if len(node_ids) != len(self.nodes):
            raise ValueError("Duplicate graph node ID")
        if len({edge.id for edge in self.edges}) != len(self.edges):
            raise ValueError("Duplicate graph edge ID")
        for edge in self.edges:
            if edge.source not in node_ids or edge.to not in node_ids:
                raise ValueError(f"Dangling graph edge {edge.id}")
            if edge.status in {"observed", "conflicting"} and not edge.evidence:
                raise ValueError(f"Edge {edge.id} needs evidence")
        return self


class Finding(Contract):
    id: str
    statement: str
    status: Literal["observed", "inferred", "unknown"]
    evidence: list[SourceRef]
    affectedNodeIds: list[str]
    uncertainty: str | None = None

    @model_validator(mode="after")
    def check_evidence(self) -> Self:
        if self.status == "observed" and not self.evidence:
            raise ValueError(f"Observed finding {self.id} needs evidence")
        return self


class AnalysisResult(Graph):
    schemaVersion: Literal["1.0"]
    snapshotIds: list[str]
    summary: str
    findings: list[Finding]
    alternatives: list[str]
    missingEvidence: list[str]

    @model_validator(mode="after")
    def check_findings(self) -> Self:
        if len({finding.id for finding in self.findings}) != len(self.findings):
            raise ValueError("Duplicate finding ID")
        return self

from collections.abc import Iterable

from .corpus import Corpus
from .models import AnalysisResult, Graph, SourceRef


def references(graph: Graph) -> Iterable[SourceRef]:
    for entity in (*graph.nodes, *graph.edges):
        yield from entity.evidence
    if isinstance(graph, AnalysisResult):
        for finding in graph.findings:
            yield from finding.evidence


def validate_citations(
    graph: Graph,
    corpus: Corpus,
    displayed_ranges: dict[str, list[tuple[int, int]]] | None = None,
) -> None:
    for ref in references(graph):
        source = corpus.lookup.get(ref.sourceId)
        if source is None:
            raise ValueError(f"Unknown cited source ID {ref.sourceId}")
        if ref.endLine > source.document.lineCount:
            raise ValueError(f"Citation range exceeds line count for {ref.sourceId}")
        if displayed_ranges is not None:
            ranges = displayed_ranges.get(ref.sourceId, [])
            next_line = ref.startLine
            for start, end in sorted(ranges):
                if start > next_line:
                    break
                next_line = max(next_line, end + 1)
                if next_line > ref.endLine:
                    break
            if next_line <= ref.endLine:
                raise ValueError(f"Citation includes lines outside the supplied context for {ref.sourceId}")

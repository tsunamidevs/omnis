# Omnis API v1

Endpoints use UTF-8 JSON with camelCase fields. FastAPI errors use the
`detail` field. Nullable metadata fields may be omitted. IDs are opaque,
except where a snapshot ID is supplied as part of an import.

| Method and path | Input | Response |
| --- | --- | --- |
| POST /api/snapshots/import | `{path, snapshotId?, observedAt?}` for a local directory or ZIP | Manifest |
| GET /api/snapshots | | `{snapshots: Manifest[]}` |
| GET /api/snapshots/{id}/manifest | | Manifest |
| GET /api/sources/{id} | Optional inclusive `startLine`, `endLine` | `{document: SourceDocument, lines: {lineNumber, text}[]}` |
| GET /api/snapshots/{id}/graph | | Graph |
| POST /api/context/preview | ContextRequest | ContextPreview |
| POST /api/analyses | ContextRequest plus optional `mode` of `mock` or `recorded` | AnalysisRun |
| GET /api/analyses/{id} | | AnalysisRun |
| POST /api/impact | `{snapshotId, nodeId}` | Impact |
| GET /api/benchmarks | | `{reports: BenchmarkReport[]}` |

- **Manifest** has `schemaVersion`, `snapshotId`, `observedAt`, `corpusHash`, `estimatedTokens`, `tokenizer`, and `sources: SourceDocument[]`.
- **SourceDocument** has `id`, `snapshotId`, `relativePath`, `kind`, `sha256`, `byteCount`, `lineCount`, `estimatedTokens`, and `observedAt`. SHA-256 covers normalized UTF-8 text. Line ranges are 1-based and inclusive.
- **SourceRef** has `sourceId`, `startLine`, and `endLine`.
- **Graph** has `nodes: InfraNode[]` and `edges: InfraEdge[]`. Nodes have `id`, `kind`, `label`, `attributes`, and `evidence: SourceRef[]`. Edges have `id`, `from`, `to`, `kind`, `status`, `evidence: SourceRef[]`, and optional `notes`. Status values are `observed`, `inferred`, and `conflicting`. A dependency points from its dependent to its prerequisite.
- **ContextRequest** has `snapshotIds: string[]`, `question: string`, optional `sourceIds: string[]`, optional `strategy` of `full`, `retrieval`, or `limited`, and optional `maxInputTokens`. The default strategy is `full`.
- **ContextPreview** has `snapshotIds`, `selectedSources: string[]`, `strategy`, `estimatedInputTokens`, `maxInputTokens`, `tokenizer`, `corpusHash`, `promptHash`, and `payload`. The payload is the array of chat messages with `role` and `content`. Overflow returns HTTP 413.
- **AnalysisRun** has `id`, `result`, and `provenance`. The result uses [AnalysisResult schema](../backend/app/schemas/analysis_result.schema.json). Provenance has `provider`, `modelId`, `mode`, `strategy`, `corpusHash`, `promptHash`, `selectedSources`, `promptVersion`, `requestedAt`, `elapsedMs`, `estimatedInputTokens`, and `usage`. Model ID and usage are nullable. Replay requires an exact original prompt and corpus match.
- **Impact** has `snapshotId`, `nodeId`, `direct`, `indirect`, `resilient`, `unknown`, and `paths`. The first four result arrays contain node IDs. Each path has `nodeId` and `edgeIds` leading from the listed dependent towards the selected prerequisite.
- **BenchmarkReport** has `schemaVersion`, `seed`, `tier`, `providerMode`, and `runs`. A run records `caseId`, `strategy`, `status`, `provenance`, `scores`, `result`, and `error`. Scores, result and error are nullable.

Fixture examples live under [fixtures/mock](../fixtures/mock). Contract changes
are documented in [decisions.md](decisions.md). The web API exposes offline
providers. Live benchmarking is a separately authorized CLI operation.

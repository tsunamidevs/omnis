# Omnis frontend

Next.js + TypeScript dashboard for the Omnis infrastructure intelligence demo.
It renders a typed infrastructure graph, an evidence-backed analysis panel, a
what-if impact estimate and a benchmark report.

## Run

```bash
cd frontend
npm install
npm run dev
```

Open <http://localhost:3000>. No backend and no credentials are required: the
UI starts from bundled synthetic fixtures.

## Checks

```bash
npm run build        # production build and type check
npm test             # Vitest + Testing Library
npm run check:fixtures  # validates mock citations, edge endpoints and ids
```

## Backend

The API client in `src/lib/api.ts` talks to `http://127.0.0.1:8000` when the
FastAPI backend is running (override with `NEXT_PUBLIC_API_BASE`). Every call
falls back to the bundled fixture, so the dashboard works offline. Endpoint
shapes follow section 6 of the product brief and are provisional until
`docs/contracts.md` and the shared schemas land; when they do, replace
`src/lib/types.ts` field definitions and point `src/lib/mock.ts` at
`fixtures/mock/example-analysis.json` and `example-graph.json`.

The frontend never calls a model API. Live inference is disabled in the UI.

## Views

- **Graph** - React Flow map with site grouping/drill-in, search, node and edge
  detail, typed edge styling (observed, inferred, conflicting) and citations.
- **What-if** - deterministic inverse-edge traversal of the typed graph with
  direct/indirect impact, candidate alternate paths and recorded unknowns.
- **Benchmark** - paired mock results table, per-case bar charts and an
  all-metrics table; unrun cells are hatched and never shown as zero.

The right panel holds the question, findings, dependency paths, alternatives,
missing evidence and the incident timeline. The evidence drawer shows the
original fixture text with the cited line range highlighted.

## Fixtures

`mock/` contains the synthetic demo environment:

| File | Contents |
|---|---|
| `example-sources.json` | 9 source documents and their line text |
| `example-graph.json` | 25 infrastructure nodes and 34 typed edges |
| `example-analysis.json` | summary, 7 findings, alternatives, missing evidence |
| `example-workspace.json` | workspace, snapshots, question, context usage, timeline, paths |
| `example-benchmark.json` | 5 benchmark cases across 4 comparison modes |

All data is fictional and every illustrative value is labelled as mock in the
UI. Nothing here is model output or a measurement.

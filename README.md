# Omnis

Self-hosted infrastructure intelligence: a typed, evidence-backed dependency
graph, incident investigation and what-if analysis over multi-document
infrastructure snapshots.

## Run the demo

You need Node.js 20 or newer. No backend, model access or API key is required:
the dashboard starts from a committed recorded bundle.

```bash
cd frontend
npm install
npm run dev
```

Open <http://localhost:3000>.

- **Recorded** is the default mode. The dashboard reads
  `fixtures/recorded/bundle.json` through its own `/api/recorded` route and
  shows the real Mereglass 1M environment: the parsed graph grouped by site,
  the source manifest, five cases, and the genuine saved full-context and
  retrieval answers with their scores, provider-reported tokens, latency and
  cited source excerpts. Every run is labelled `recorded`; no model call is
  made.
- **Compare** switches between the five cases and shows the two answers for the
  same question side by side. **Graph** highlights the affected and cited nodes
  on the real graph. **Benchmark** is driven by the saved reports, and unrun
  cells are hatched rather than shown as zero.
- **Mock** keeps the small fictional Ridgepoint fixture for offline UI work.
- **Live** stays off and is not reachable from the dashboard.

### Optional backend

The FastAPI service can serve the same snapshots, replay exact recorded
responses and answer benchmark queries. It is not needed for the demo above.

```bash
python -m venv .venv
.venv/Scripts/activate        # PowerShell; use source .venv/bin/activate elsewhere
python -m pip install -r requirements-dev.txt
python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

Set `OMNIS_RECORDINGS` and `OMNIS_REPORTS` to expose recordings and reports,
and import a snapshot through `POST /api/snapshots/import`. See
[backend setup](docs/backend.md) and the [API contract](docs/contracts.md).

### Regenerate the recorded bundle

The exporter reads the generated Mereglass dataset, recordings and reports from
the git-ignored `.brief/` directory and writes the committed bundle:

```bash
python scripts/export_demo.py
```

It keeps only the manifest, the parsed graph, each case question, the saved
runs and scores, and the cited source ranges with context. It never reads the
evaluator answer key, and it refuses to write a bundle over the size limit.

## Checks

```bash
# frontend
cd frontend
npm run build
npm test
npm run check:fixtures

# backend (after installing requirements-dev.txt)
python -m pytest backend/tests -q
```

All bundled data is fictional. Mock and illustrative values are labelled in the
UI, recorded runs are labelled as replayed saved responses, and live inference
is disabled.

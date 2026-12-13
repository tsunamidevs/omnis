# Omnis

Omnis reads every config, log, runbook and change sheet from a whole
infrastructure estate in one pass and answers questions about it, with each
claim tied to the source lines that support it.

Real outages rarely live in one file. A switch change, a storage mount and a
backup job log can each look fine alone. Omnis hands the model the whole
estate at once, up to 3 million tokens of it, instead of the few chunks a
search index happens to pick.

It produces:

- a typed dependency graph of sites, hosts, services and links, built from the
  documents;
- incident answers that name a root cause, cite every source range used, and
  say so when the records cannot settle the question;
- what-if impact for planned maintenance, traced through the graph.

![Full context and retrieval answers to the same outage question, side by side](docs/media/compare.png)

## Does whole-estate context help? We measured it

We ran 41 requests against SubQ Savant (`subq-savant-1.4`) over four
synthetic estates of 1M and 3M tokens. Each question was asked twice: once with
the full estate and once with a 128k-token BM25 retrieval baseline.

- **Where it helped:** on the incident whose cause spans four systems, the
  full-context answers cited all the required evidence in 4 of 4 estates and
  named the cause in 4 of 4 (by hand check). The retrieval answers cited 60% of
  the evidence and named the cause cleanly in 2 of 4.
- **Where it didn't:** on schedule drift, maintenance impact, inventory
  counting and an unanswerable question, retrieval matched full context. Both
  correctly refused to guess on the unanswerable one, 8 of 8.
- **Cost:** 34.6M prompt tokens, $0. Every request used the free contest API
  on a free key.

Full table, hand-check notes and the one failed run:
[benchmarks/results/RESULTS.md](benchmarks/results/RESULTS.md). The raw model
responses are committed in `benchmarks/results/recordings/`, so every number
can be checked without calling the API.

## How Savant is used

`backend/app/context.py` builds one prompt from the selected snapshot. Each
source document goes in whole, wrapped in a header with its ID, path and hash,
and every line is numbered. The model must answer in a strict JSON schema where
each finding cites source IDs and line ranges, and the scorer checks every
citation against the real files. The 1M estates are about 1.06M prompt
tokens and the 3M estate about 3.16M, sent as a single request with no
chunking.

All data here is generated. The estates use made-up names and documentation
IP ranges, and the answer key is written separately and never shown to the
model.

**Try it in the browser:** <https://tsunamidevs.github.io/omnis/>. It is a static copy of the dashboard that replays the saved runs and makes no model calls.

## Run the demo

You need Node.js 20 or newer. No backend, model access or API key is required:
the dashboard starts from a committed recorded bundle.

```bash
cd frontend
npm install
npm run dev
```

Open <http://localhost:3000>.

`npm run build:static` writes the same dashboard as plain files to `frontend/out/`
(set `NEXT_PUBLIC_BASE_PATH` when it is served from a subpath, for example `/omnis`).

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

Generate the Mereglass 1M estate, then export the committed bundle from the
saved reports and recordings:

```bash
python -m datasets.generator.generate .brief/mereglass-1m --tier 1m --seed 1701
python scripts/export_demo.py --reports benchmarks/results/reports --recordings benchmarks/results/recordings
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

## Licence

MIT. See [LICENSE](LICENSE).

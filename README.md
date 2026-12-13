# Omnis

Self-hosted infrastructure intelligence: a typed, evidence-backed dependency
graph, incident investigation and what-if analysis over multi-document
infrastructure snapshots.

## Frontend

The dashboard is a Next.js app in [`frontend/`](frontend/).

```bash
cd frontend
npm install
npm run dev
```

Open <http://localhost:3000>. No backend, model access or API key is required:
the UI falls back to bundled synthetic fixtures. When the FastAPI backend is
running on `http://127.0.0.1:8000`, the thin API client uses it where endpoints
are available.

Checks:

```bash
cd frontend
npm run build
npm test
npm run check:fixtures
```

All bundled data is fictional. Mock and illustrative values are labelled in the
UI, and live inference is disabled.

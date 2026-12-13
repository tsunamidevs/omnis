# Backend setup

Use Python 3.12 from the repository root. Create a virtual environment,
then activate it before installing dependencies. In PowerShell use
`.venv/Scripts/Activate.ps1` or call `.venv/Scripts/python` directly.

```sh
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
python -c "from backend.app.corpus import encoding; encoding()"
python -m datasets.generator.generate var/demo --tier smoke
python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

The tokenizer setup caches the public o200k_base vocabulary on first use.
The web server starts with no inference credentials. Its local interactive
API reference is at http://127.0.0.1:8000/docs.

Import one directory at a time using `POST /api/snapshots/import`. For
the sample current snapshot, use this request body from the repository root.

```json
{
  "path": "var/demo/snapshots/mereglass-2026-12-12",
  "snapshotId": "mereglass-2026-12-12",
  "observedAt": "2026-12-12T14:30:00Z"
}
```

Use the snapshot ID and observation timestamp in its accompanying generator
manifest to reproduce the same corpus hash. Use the December 5 snapshot for the
historical comparison. The generated `questions.json` contains the exact
question text and snapshot IDs to use for offline replay. Request `POST /api/context/preview` to see the exact
messages, scope, and estimated token count locally.

The importer accepts UTF-8 source directories and ZIPs. It normalizes line
endings and redacts common credential assignments, URL passwords, and private
key blocks while keeping line numbers. Inspect the sanitized source and exact
payload before sharing anything. It stores source text, manifests, graph facts,
and analyses in `var/omnis.sqlite3`. Set `OMNIS_DB` to use a different location.

The initial graph parsers read switch VLANs and links, UCI interfaces and
resolvers, virtualization and backup definitions, Compose services, systemd
units, DNS zones, inventory, and recognized event and registration formats.
Other text remains available for citation. The demo Compose export uses
`x-omnis` to represent explicitly declared storage prerequisites,
interchangeable alternatives, and unverified relationships. Impact walks
prerequisites in reverse and uses those declarations when reporting resilient
and uncertain services.

Run the acceptance tests with `python -m pytest backend/tests -q`.
See [API contract](contracts.md) and [benchmark methodology](benchmark-methodology.md).

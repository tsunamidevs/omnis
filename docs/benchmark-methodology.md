# Benchmark methodology

Mereglass Cooperative is a fictional multi-site environment. The generator
creates a current snapshot at roughly the requested tier and a smaller
historical snapshot for comparisons. It varies operational volumes, schedules,
roles, and evidence positions using `--seed`. Infrastructure addresses use
documentation ranges. Build `smoke`, `128k`, `500k`, `1m`, or `3m`.
Token counts are local o200k_base estimates.

```sh
python -m datasets.generator.generate var/demo --tier smoke --seed 1701
python -m benchmarks.run var/demo --report benchmarks/results/mock-smoke.json
python -m benchmarks.run var/demo --case interruption --strategy full --strategy retrieval --plan
```

Each snapshot contains source documents only. The public question catalog
selects the snapshots for a question. Ground truth is written separately under
`evaluator/` and is used by the scorer. Its files and metadata are excluded
from prompts and the lexical index.

The full strategy sends the complete selected corpus. SQLite FTS5 indexes
32-line chunks with 8 lines of overlap, ranks lexical matches by BM25, and
weights matches in source paths. The limited strategy selects a deterministic
prefix. Both baselines have the same 128,000-token ceiling by default,
including schema and question. Retrieval can use less if relevant matches run
out. The graph baseline uses documented dependencies for the maintenance
case and reports other cases as inapplicable. The local mock uses authored
answers where its supporting sources are visible. Mock rows exercise the
pipeline and do not measure Savant accuracy.

Each report retains individual outcomes with the strategy, estimated context,
provider mode, settings, hashes and status. Citation validity verifies source
IDs and supplied line ranges. Expected-evidence coverage measures whether
required source ranges were cited. Human inspection is needed to establish
entailment. The scorer considers case-specific text patterns, exact affected
node and dependency IDs, and abstention language. Review text-pattern misses and unsupported
claims manually before making comparative claims.

## Live and recorded operation

Only run live when the account owner has confirmed model availability, enough
quota, and zero-cost access for the time window. Verify the request size that
the endpoint accepts. The local request planner shows estimated tokens and
uncompressed JSON sizes in bytes. Check the account's actual limits in its
console. [Model documentation](https://docs.subq.ai/using-the-api/models/) ·
[Rate limits](https://docs.subq.ai/using-the-api/rate-limits/)

Live requires `--live`, `--max-requests`, `--max-input-tokens`, `--report`,
`OMNIS_CONFIRMED_NO_CHARGE=1`, and a future UTC timestamp in
`OMNIS_LIVE_EXPIRES_UTC`. Use the earlier of provider eligibility and any
locally enforced cutoff. Configure `SUBQ_API_KEY` through the environment, or
point `SAVANT_CLIENT_DIR` to the shared client when operating in the shared
environment. The CLI limits estimated input per request and the serialized
JSON body. It stops further live calls after a failure and does not retry.

Start with paired full and retrieval interruption requests at the 1M tier, then
repeat at 3M. Use `--plan` with the same selectors to see the exact proposed
inputs before authorizing a call. Use the same model ID, reasoning setting and
output allowance across model strategies. Keep raw responses in a private
directory using `--recordings` until their contents have been reviewed.

Replay with `--provider recorded` and the original selectors, dataset, and
baseline budget. The response must match the original prompt and corpus
hashes. Recorded provenance preserves actual provider usage when available.
Set `OMNIS_RECORDINGS` and `OMNIS_REPORTS` to expose the corresponding
recordings and reports through the local web API.

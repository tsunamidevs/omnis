# Decisions

- The v1 API uses the field names in the product brief. The analysis schema
  and fixture examples are versioned together.
- The web API supports mock and exact recorded replay. Live inference is
  available through the explicitly authorized benchmark CLI.

## Scorer 1.2: affected systems matched by name

The first live run showed both strategies naming the right affected system with a different kind prefix
than the evaluator's key (`service:quill-verifier` against `container:quill-verifier`). The model never sees
the key's prefixes, so precision and recall of affected systems are now computed on the name after the
prefix. The strict ID match is still reported as `affectedServicePrecisionStrict` / `affectedServiceRecallStrict`.
The change applies to every strategy alike; saved responses are untouched and all reports are re-scored from them.

## Output allowance 32,768 tokens

High reasoning effort counts against the completion allowance. The first 1M-token run used 14,458 completion
tokens, so the original 8,192 allowance would have cut answers off. All live runs use 32,768.

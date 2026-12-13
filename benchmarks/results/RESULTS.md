# Results: SubQ Savant on Omnis, 13 December 2026

These are the live runs behind the Omnis demo. Every row is one request to
`subq-savant-1.4` on the free contest API. The raw responses are in
[`recordings/`](recordings/) and the scored reports are in [`reports/`](reports/).
The table at the bottom is generated with `python -m benchmarks.summarize benchmarks/results/reports`.

- 41 requests, 34.6M prompt tokens, 229k completion tokens, $0 spent.
- Four synthetic estates: Mereglass (seed 1701) at 1M and 3M tokens, and two
  more 1M estates from seeds 2207 and 3313. Each seed generates a different
  estate around the same five planted questions.
- Scorer version 1.2, reasoning effort `high`, 32,768 output tokens.
- One run per cell. There are no repeats, so these numbers show what happened
  once and say nothing about variance.

## What we found

**Full context mattered on the one question that needs evidence from four
systems at once.** The interruption question asks why overnight verification
stopped. The answer runs through a network change sheet, a switch trunk, an NFS
endpoint and a backup job log, and no single file names the cause.

| interruption, 4 estates | full context (1.06M to 3.16M tokens) | retrieval (128k budget) |
|---|---|---|
| required evidence cited | 1.00 in 4 of 4 | 0.60 in 4 of 4 |
| root cause, regex scorer | 3 of 4 | 1 of 4 |
| root cause, read by hand | 4 of 4 | 2 of 4 correct, 2 of 4 partial |

The two partial retrieval answers (Mereglass 1M and 3M) name the change and the
uplink, but one calls the fault "inferred rather than directly proven" and the
other never says which VLAN went missing. The regex miss on seed 2207 full is a
wording miss: that answer says the change "retired a temporary test tag" and then
traces the NFS path over VLAN 176, which is the planted cause.

A plain 128k prefix of the 1M Mereglass estate (the `limited` strategy) got the
service right but the cause wrong. It cited none of the required evidence and
said the logs it needed were missing.

**On the other four questions, a 128k retrieval baseline did as well as full
context, faster.** This is the honest result and we are not hiding it.

| question | what it tests | full | retrieval |
|---|---|---|---|
| drift | two schedules that disagree by an hour | 4 of 4 | 4 of 4 |
| maintenance | what breaks if one storage copy goes offline | 4 of 4 | 3 of 3, plus 1 schema error |
| inventory | count active appliances across three sites | 4 of 4 | 4 of 4 |
| ambiguous | a symptom with two causes the records cannot separate | 4 of 4 abstained correctly | 4 of 4 abstained correctly |

These counts are from reading every answer. The automatic scorer disagrees in
three places, and in each case the answer is right:

- **Ambiguous.** The scorer looks for abstention phrases and misses wordings like
  "does not establish" and "cannot distinguish". It passed 3 of 8; all 8 say the
  cause is not established.
- **Maintenance.** The expected answer marks one service as unknown. The scorer
  reads that as abstaining from the whole question. All 7 completed answers name
  the affected service, the resilient one and the unknown one.
- **Inventory.** All 8 answers give 2, 3 and 1 per site and 6 in total. The
  scorer's total pattern missed 4 of them on phrasing.

We stopped tuning the scorer once the runs were in, because changing the scorer
after seeing the answers is how a benchmark gets bent toward the wanted result.
The change from 1.1 to 1.2 was made before the second batch and is logged in
[`docs/decisions.md`](../../docs/decisions.md).

**One failure.** The seed 2207 maintenance retrieval answer added a field the
response schema does not allow (`findings[3].kind`), so validation rejected it.
It stays in the table as an error.

**Speed.** Full-context answers took 45 to 213 seconds; retrieval took 24 to 161.

## All runs

| dataset | case | strategy | status | root cause (regex) | facts | evidence coverage | citations valid | abstention ok | prompt tokens | seconds |
|---|---|---|---|---|---|---|---|---|---|---|
| mereglass-1m | ambiguous | full | ok | - | 1.00 | 1.00 | 1.00 | yes | 1,055,646 | 185 |
| mereglass-1m | ambiguous | retrieval | ok | - | 1.00 | 1.00 | 1.00 | no | 133,667 | 64 |
| mereglass-1m | drift | full | ok | yes | 1.00 | 1.00 | 1.00 | yes | 1,140,882 | 45 |
| mereglass-1m | drift | retrieval | ok | yes | 1.00 | 1.00 | 1.00 | yes | 134,090 | 26 |
| mereglass-1m | interruption | limited | ok | no | 0.40 | 0.00 | 1.00 | yes | 134,238 | 54 |
| mereglass-1m | interruption | full | ok | yes | 1.00 | 1.00 | 1.00 | yes | 1,055,651 | 213 |
| mereglass-1m | interruption | retrieval | ok | no | 1.00 | 0.60 | 1.00 | yes | 133,922 | 161 |
| mereglass-1m | inventory | full | ok | - | 0.75 | 1.00 | 1.00 | yes | 1,055,654 | 45 |
| mereglass-1m | inventory | retrieval | ok | - | 1.00 | 1.00 | 1.00 | yes | 131,235 | 45 |
| mereglass-1m | maintenance | full | ok | - | 1.00 | 1.00 | 1.00 | no | 1,055,643 | 77 |
| mereglass-1m | maintenance | retrieval | ok | - | 1.00 | 1.00 | 1.00 | yes | 137,688 | 64 |
| mereglass-3m | ambiguous | full | ok | - | 1.00 | 1.00 | 1.00 | no | 3,155,089 | 116 |
| mereglass-3m | ambiguous | retrieval | ok | - | 1.00 | 1.00 | 1.00 | yes | 133,190 | 62 |
| mereglass-3m | drift | full | ok | yes | 1.00 | 1.00 | 1.00 | yes | 3,240,323 | 74 |
| mereglass-3m | drift | retrieval | ok | yes | 1.00 | 1.00 | 1.00 | yes | 137,243 | 29 |
| mereglass-3m | interruption | full | ok | yes | 1.00 | 1.00 | 1.00 | yes | 3,155,094 | 177 |
| mereglass-3m | interruption | retrieval | ok | no | 1.00 | 0.60 | 1.00 | yes | 134,028 | 88 |
| mereglass-3m | inventory | full | ok | - | 0.75 | 1.00 | 1.00 | yes | 3,155,097 | 135 |
| mereglass-3m | inventory | retrieval | ok | - | 1.00 | 1.00 | 1.00 | yes | 130,395 | 28 |
| mereglass-3m | maintenance | full | ok | - | 1.00 | 1.00 | 1.00 | no | 3,155,086 | 97 |
| mereglass-3m | maintenance | retrieval | ok | - | 1.00 | 1.00 | 1.00 | no | 135,412 | 33 |
| seed2207-1m | ambiguous | full | ok | - | 1.00 | 1.00 | 1.00 | no | 1,055,517 | 104 |
| seed2207-1m | ambiguous | retrieval | ok | - | 1.00 | 1.00 | 1.00 | no | 133,683 | 50 |
| seed2207-1m | drift | full | ok | yes | 1.00 | 1.00 | 1.00 | yes | 1,140,689 | 50 |
| seed2207-1m | drift | retrieval | ok | yes | 1.00 | 1.00 | 1.00 | yes | 133,815 | 57 |
| seed2207-1m | interruption | full | ok | no | 1.00 | 1.00 | 1.00 | yes | 1,055,522 | 126 |
| seed2207-1m | interruption | retrieval | ok | no | 0.80 | 0.60 | 1.00 | yes | 134,071 | 64 |
| seed2207-1m | inventory | full | ok | - | 1.00 | 1.00 | 1.00 | yes | 1,055,525 | 66 |
| seed2207-1m | inventory | retrieval | ok | - | 0.75 | 1.00 | 1.00 | yes | 131,198 | 45 |
| seed2207-1m | maintenance | full | ok | - | 1.00 | 1.00 | 1.00 | no | 1,055,514 | 78 |
| seed2207-1m | maintenance | retrieval | error | - | - | - | - | - | - | 0 |
| seed3313-1m | ambiguous | full | ok | - | 1.00 | 1.00 | 1.00 | yes | 1,055,594 | 166 |
| seed3313-1m | ambiguous | retrieval | ok | - | 1.00 | 1.00 | 1.00 | no | 133,670 | 65 |
| seed3313-1m | drift | full | ok | yes | 1.00 | 1.00 | 1.00 | yes | 1,140,809 | 76 |
| seed3313-1m | drift | retrieval | ok | yes | 1.00 | 1.00 | 1.00 | yes | 134,015 | 24 |
| seed3313-1m | interruption | full | ok | yes | 1.00 | 1.00 | 1.00 | yes | 1,055,599 | 148 |
| seed3313-1m | interruption | retrieval | ok | yes | 1.00 | 0.60 | 1.00 | yes | 134,066 | 95 |
| seed3313-1m | inventory | full | ok | - | 1.00 | 1.00 | 1.00 | yes | 1,055,602 | 64 |
| seed3313-1m | inventory | retrieval | ok | - | 0.75 | 1.00 | 1.00 | yes | 131,250 | 33 |
| seed3313-1m | maintenance | full | ok | - | 1.00 | 1.00 | 1.00 | yes | 1,055,591 | 95 |
| seed3313-1m | maintenance | retrieval | ok | - | 1.00 | 1.00 | 1.00 | no | 137,687 | 66 |

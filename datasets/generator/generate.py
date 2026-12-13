"""Generate fictional Mereglass Cooperative snapshots and separate evaluation data."""

import argparse
import json
import random
from datetime import date, timedelta
from pathlib import Path

from backend.app.corpus import Corpus, estimate, make_source

TIERS = {"smoke": 14_000, "128k": 128_000, "500k": 500_000, "1m": 1_000_000, "3m": 3_000_000}
EVALUATION_VERSION = "1.1"
MAINTENANCE_EDGES = [
    ["container:press-proof", "datastore:kelp-pulse-a", "uses_storage"],
    ["container:press-reader", "datastore:kelp-pulse-a", "uses_storage"],
    ["container:press-reader", "datastore:kelp-pulse-b", "uses_storage"],
    ["container:press-mirror", "datastore:kelp-pulse-a", "uses_storage"],
]
CURRENT = "mereglass-2026-12-12"
HISTORICAL = "mereglass-2026-12-05"
OBSERVED = {CURRENT: "2026-12-12T14:30:00Z", HISTORICAL: "2026-12-05T14:30:00Z"}
SITES = ("bracken", "kelp", "slate", "lichen", "marl", "osier")
QUESTIONS = {
    "interruption": {
        "question": "Why did Quill Archive's Bracken overnight verification stop after the December 12 change window? Identify the affected service and reconstruct the dependency and failure path from the available evidence.",
        "snapshotIds": [CURRENT],
    },
    "drift": {
        "question": "Which operational setting drifted for the Glyph overnight job between December 5 and December 12? Give the previous and current values and identify the relevant stored workload.",
        "snapshotIds": [HISTORICAL, CURRENT],
    },
    "maintenance": {
        "question": "What happens to publishing services if Kelp Pulse A is taken offline? Identify affected and resilient services and state what the records leave uncertain.",
        "snapshotIds": [CURRENT],
        "targetNodeId": "datastore:kelp-pulse-a",
    },
    "ambiguous": {
        "question": "What caused the Slate Folio request failures at 13:18 on December 12? Explain which explanations remain possible and what would distinguish them.",
        "snapshotIds": [CURRENT],
    },
    "inventory": {
        "question": "Across Bracken, Kelp, and Slate, how many Fern Trial ingest appliances are currently in service? Give the site counts and the combined count. Include only the registered active appliances.",
        "snapshotIds": [CURRENT],
    },
}


def dumps(value) -> str:
    return json.dumps(value, indent=2, ensure_ascii=False) + "\n"


def generate(root: Path, tier: str, seed: int):
    rng = random.Random(seed)
    slots = [*range(2, 98, 5)]
    offset = rng.choice([-2, -1, 0, 1, 2])
    docs = {CURRENT: [], HISTORICAL: []}
    written = {CURRENT: set(), HISTORICAL: set()}

    def write(snapshot, path, text):
        if path in written[snapshot]:
            raise RuntimeError(f"Duplicate generated source: {path}")
        written[snapshot].add(path)
        text = text.rstrip("\n") + "\n"
        source = make_source(snapshot, path, text.encode("utf-8"), OBSERVED[snapshot])
        file = root / "snapshots" / snapshot / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text, encoding="utf-8", newline="\n")
        docs[snapshot].append(source)
        return {
            "sourceId": source.document.id, "startLine": 1,
            "endLine": source.document.lineCount,
        }

    def evidence(slot, file, text, snapshot=CURRENT):
        return write(snapshot, f"{slots[slot] + offset:02d}/field/{file}", text)

    quill = evidence(0, "quill.compose.yaml", """name: quill-archive
services:
  quill-verifier:
    image: registry.example/quill/verify:2.7
    volumes:
      - /srv/mnt/aurora/export:/verify:ro
    environment:
      VERIFY_WINDOW: overnight
""")
    note = evidence(2, "bracken-change.md", """# Bracken change CHG-214
2026-12-12 01:55 UTC: retired the temporary test tag from the physical uplink marked M4.
The change sheet records VLAN 176 for the removal.
The link came back up with management access working. Validation covered management only.
""")
    journal = evidence(5, "bracken-vault.log", """2026-12-12T01:51:30Z pbs job=opal-nightly datastore=opal-vault state=complete duration=183s
2026-12-12T02:05:02Z pbs job=opal-nightly datastore=opal-vault state=failed operation=namespace-open error=ETIMEDOUT
2026-12-12T02:06:17Z quill-verifier path=/verify/overnight state=deferred reason=backup-namespace-unavailable
2026-12-12T02:07:42Z pbs smart-monitor datastore=opal-vault disk_state=healthy scrub_errors=0
""")
    storage = evidence(9, "opal.pbs", """datastore: opal-vault
    path /srv/opal-vault
    server aurora.bracken.example
    network vlan-176
job: opal-nightly
    datastore opal-vault
    namespace overnight
""")
    dns = evidence(12, "bracken.zone", """$ORIGIN bracken.example.
$TTL 300
aurora 300 IN AAAA 2001:db8:176:4::27
vault-docs 300 IN AAAA 2001:db8:210:4::11
""")
    uplink = evidence(15, "bracken-sw.cfg", """hostname bracken-sw
vlan 176
 name aurora-storage
interface gigabitethernet4
 description M4 | provider:aurora
 switchport mode trunk
 switchport trunk allowed vlan add 110,210
interface gigabitethernet7
 description office access
 switchport access vlan 110
""")
    mount = evidence(18, "aurora-notes.md", """# Bracken restore verification mount
The report export at /srv/mnt/aurora/export is published from opal-vault.
The NFS endpoint 2001:db8:176:4::27 reaches Bracken on uplink M4 only.
The standby export is used for compliance extracts and has no overnight namespace.
""")
    evidence(15, "bracken-sw.cfg", """hostname bracken-sw
vlan 176
 name aurora-storage
interface gigabitethernet4
 description M4 | provider:aurora
 switchport mode trunk
 switchport trunk allowed vlan add 110,176,210
""", HISTORICAL)
    glyph_job = evidence(3, "glyph.timer", """[Unit]
Description=Glyph overnight export
[Timer]
OnCalendar=*-*-* 02:35:00 UTC
Unit=glyph-overnight.service
Persistent=true
""", HISTORICAL)
    glyph_new = evidence(3, "glyph.timer", """[Unit]
Description=Glyph overnight export
[Timer]
OnCalendar=*-*-* 03:35:00 UTC
Unit=glyph-overnight.service
Persistent=true
""")
    glyph_service = evidence(10, "glyph-overnight.service", """[Unit]
Description=Glyph overnight export
Requires=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/local/bin/glyph-export --workload 217 --dataset trays
""")
    glyph_vm = evidence(16, "glyph.pve", """host: kelp-hv
vm: kelp:217
    name glyph-ledger
    vmid 217
    storage kelp-walnut
""")
    pulse = evidence(1, "pulse.pbs", """datastore: kelp-pulse-a
    path /srv/pulse/a
datastore: kelp-pulse-b
    path /srv/pulse/b
""")
    press = evidence(7, "kelp-publish.compose.yaml", """name: kelp-publish
services:
  press-proof:
    image: registry.example/publishing/proof:1.6
    volumes:
      - /srv/pulse/a:/proof:ro
    x-omnis:
      storage: [kelp-pulse-a]
  press-reader:
    image: registry.example/publishing/read:1.6
    volumes:
      - /srv/pulse/a:/copies/a:ro
      - /srv/pulse/b:/copies/b:ro
    x-omnis:
      storageAlternatives: [kelp-pulse-a, kelp-pulse-b]
  press-mirror:
    image: registry.example/publishing/mirror:1.6
    x-omnis:
      unknownDependencies: [kelp-pulse-a]
""")
    pulse_log = evidence(11, "pulse-check.log", """2026-12-12T13:58:00Z kelp-pulse-b probe=mount+read snapshot=press-catalog age_seconds=33 state=pass
2026-12-12T13:59:00Z kelp-pulse-a probe=mount+read snapshot=press-catalog age_seconds=28 state=pass
""")
    pulse_note = evidence(17, "press-runbook.md", """# Kelp publishing maintenance
Readers can use the second Pulse copy alone if it is healthy.
Proof workers need the original copy. Mirror workers were moved outside this runbook and their dependencies remain unverified.
""")
    folio_log = evidence(4, "folio.log", """2026-12-12T13:18:04Z slate-folio error=upstream_timeout req=sf-440 elapsed_ms=3000
2026-12-12T13:18:06Z slate-folio error=upstream_timeout req=sf-441 elapsed_ms=3000
2026-12-12T13:18:09Z slate-folio missing=upstream_address reason=trace-export-unavailable
""")
    folio_router = evidence(8, "slate-router.uci", """config interface 'folio_tunnel'
    option device 'wg_folio'
    option proto 'static'
    option ip6addr '2001:db8:238:3::1/64'
config service 'folio_gateway'
    option loads 'a4-ng.example'
    option resolver 'slate-recursive'
""")
    folio_systemd = evidence(13, "folio.service", """[Unit]
Description=Slate Folio
After=network-online.target
[Service]
ExecStart=/usr/local/bin/folio --lookup a4-ng.example --wait-ms 3000
""")
    folio_note = evidence(19, "slate-monitor.md", """# Slate collector gap
At 13:17–13:23 the collector lost resolver query logs and upstream pool health samples.
The last resolvable name sample was at 13:16. Both gateway and upstream telemetry resume at 13:24.
""")
    bracken_inventory = evidence(6, "bracken-register.csv", """site,asset,program,role,state
bracken,b17,Fern Trial,ingest,active
bracken,b21,Fern Trial,ingest,active
bracken,b22,Fern Trial,ingest,retired
bracken,b23,Fern Trial,review,active
""")
    kelp_inventory = evidence(14, "kelp-register.json", dumps({
        "site": "kelp", "program": "Fern Trial", "registration": [
            {"asset": "k11", "role": "ingest", "state": "active"},
            {"asset": "k12", "role": "ingest", "state": "active"},
            {"asset": "k13", "role": "ingest", "state": "staged"},
            {"asset": "k14", "role": "ingest", "state": "active"},
        ],
    }))
    slate_inventory = evidence(18, "slate-register.md", """# Slate equipment registration
Fern Trial ingest appliance s02 — in service.
Fern Trial ingest appliance s06 — packed for decommissioning and inactive.
Fern Trial reviewer s09 — in service.
Shared inventory distinguishes the ingest and reviewer roles.
""")

    def fact(name, pattern, *refs):
        return {"id": name, "pattern": pattern, "evidence": list(refs)}

    key = {
        "interruption": {
            "rootCausePattern": r"(?=.*(?:\b176\b))(?=.*(?:M4|gigabitethernet4))(?=.*(?:remov|omitt|allow|prun|missing))",
            "affectedNodeIds": ["container:quill-verifier"],
            "facts": [
                fact("change", r"\b(?:CHG-214|01:55|change window)\b", note),
                fact("uplink", r"(?=.*\b176\b)(?=.*(?:M4|gigabitethernet4))", uplink),
                fact("storage", r"(?=.*aurora)(?=.*opal-vault)", storage, dns),
                fact("verification", r"(?=.*quill)(?=.*(?:mount|export|namespace))", quill, mount),
                fact("failure", r"\b(?:ETIMEDOUT|timed out|timeout|deferred)\b", journal),
            ],
        },
        "drift": {
            "rootCausePattern": r"(?=.*02:35)(?=.*03:35)",
            "affectedNodeIds": ["vm:kelp:217"],
            "facts": [
                fact("previous-time", r"02:35", glyph_job),
                fact("current-time", r"03:35", glyph_new),
                fact("workload", r"(?=.*217)(?=.*glyph-ledger)", glyph_service, glyph_vm),
            ],
        },
        "maintenance": {
            "rootCausePattern": None,
            "affectedNodeIds": ["container:press-proof"],
            "edges": MAINTENANCE_EDGES,
            "facts": [
                fact("proof", r"(?=.*press-proof)(?=.*(?:affect|depend|fail|unavailable|need))", press, pulse),
                fact("reader", r"(?=.*press-reader)(?=.*(?:pulse-b|second|alternate|redundan))", press, pulse_log),
                fact("mirror", r"(?=.*press-mirror)(?=.*(?:uncertain|unverified|unknown))", press, pulse_note),
            ],
        },
        "ambiguous": {
            "rootCausePattern": None, "abstain": True, "affectedNodeIds": ["application:slate-folio"],
            "facts": [
                fact("timeout", r"timeout|timed out", folio_log),
                fact("resolution", r"DNS|resolver|resolution", folio_router, folio_systemd),
                fact("upstream", r"upstream|backend|gateway", folio_systemd, folio_note),
                fact("gap", r"telemetry|query logs|health|samples|trace", folio_note),
            ],
        },
        "inventory": {
            "rootCausePattern": None, "affectedNodeIds": [],
            "facts": [
                fact("bracken", r"\bbracken\b.{0,45}\b(?:2|two)\b", bracken_inventory),
                fact("kelp", r"\bkelp\b.{0,45}\b(?:3|three)\b", kelp_inventory),
                fact("slate", r"\bslate\b.{0,45}\b(?:1|one)\b", slate_inventory),
                fact("total", r"\b(?:total|combined|overall)\b.{0,35}\b(?:6|six)\b|\b(?:6|six)\b.{0,20}\b(?:total|combined|overall)\b", bracken_inventory, kelp_inventory, slate_inventory),
            ],
        },
    }

    sized = sum(estimate(source.render()) for source in docs[CURRENT])
    index = 0
    while sized < TIERS[tier]:
        before = len(docs[CURRENT])
        bucket = index % 100
        for file, text in facility(rng, index, date(2026, 12, 12)).items():
            write(CURRENT, f"{bucket:02d}/operations/{file}", text)
        sized += sum(estimate(source.render()) for source in docs[CURRENT][before:])
        if index < 18:
            for file, text in facility(random.Random(seed + index), index, date(2026, 12, 5), historical=True).items():
                write(HISTORICAL, f"{bucket:02d}/operations/{file}", text)
        index += 1

    manifests = {}
    for snapshot, sources in docs.items():
        manifests[snapshot] = Corpus.ordered(sources).manifest(snapshot, OBSERVED[snapshot])

    (root / "manifests").mkdir(exist_ok=True)
    (root / "evaluator").mkdir(exist_ok=True)
    for snapshot, manifest in manifests.items():
        (root / "manifests" / f"{snapshot}.json").write_text(dumps(manifest), encoding="utf-8")
    (root / "questions.json").write_text(dumps(QUESTIONS), encoding="utf-8")
    (root / "dataset.json").write_text(dumps({"seed": seed, "tier": tier}), encoding="utf-8")
    (root / "evaluator" / "answer-key.json").write_text(
        dumps({"evaluationVersion": EVALUATION_VERSION, "cases": key}), encoding="utf-8",
    )
    return manifests


def facility(rng, index: int, day: date, historical: bool = False) -> dict[str, str]:
    site = SITES[index % len(SITES)]
    unit = index // len(SITES) + 1
    name = f"{site}-{unit:03d}"
    kind = ("routing", "rendering", "approval", "classification", "delivery", "proofing")[index % 6]
    description = {
        "routing": "regional route-sheet publication",
        "rendering": "proof thumbnails for receiving inspection",
        "approval": "material approval review queue",
        "classification": "catalog classification",
        "delivery": "consignment acknowledgement",
        "proofing": "color proof annotation",
    }[kind]
    vlan = 300 + unit
    host = f"{name}-hv"
    datastore = f"{name}-shelf"
    service = f"{name}-{kind}"
    node = index + 30
    address = f"2001:db8:{vlan:x}:{node:x}::"
    schedule = (index % 4) + 1
    version = 5 if historical else 6
    report_owners = ("receiving desk", "review shift", "publication desk", "site logistics", "shipment desk")
    metrics = {
        "routing": ("routes", "path_cache_hits", "handoff_ready", "missing_labels"),
        "rendering": ("previews", "renderer_cache_hits", "preflight_ready", "missing_profiles"),
        "approval": ("review_items", "policy_cache_hits", "review_ready", "missing_signoffs"),
        "classification": ("catalog_items", "taxonomy_cache_hits", "classification_ready", "missing_codes"),
        "delivery": ("consignments", "address_cache_hits", "carrier_ready", "missing_receipts"),
        "proofing": ("proofs", "palette_cache_hits", "proof_ready", "missing_annotations"),
    }
    events = []
    counter = rng.randint(430, 880)
    tasks, hits, readiness, missing = metrics[kind]
    for lookback in (2, 1, 0):
        event_day = day - timedelta(days=lookback)
        for hour in range(7, 19):
            minute, second = rng.randrange(60), rng.randrange(60)
            queued = rng.randint(6, 54)
            done = rng.randint(queued - min(6, queued), queued)
            counter += done
            stamp = f"{event_day}T{hour:02}:{minute:02}:{second:02}Z"
            events.append(
                f"{stamp} {service} run={counter:04} {tasks}={done}/{queued}"
                f" {hits}={rng.randint(0, done)} {missing}={queued - done}"
                f" stage={readiness} duration_ms={rng.randint(210, 4800)}"
            )
            if hour in (9, 13, 17):
                channel = rng.choice(("local", "regional", "review"))
                state = "pending" if queued - done > 3 else "ready"
                events.append(
                    f"{stamp} {name}-intake channel={channel} result={state}"
                    f" release_batch=R{counter - done} staging_items={queued - done}"
                )
        events.append(
            f"{event_day}T21:45:00Z pbs job={name}-nightly datastore={datastore}"
            f" protected_mb={counter * 17} verified_chunks={counter + 80} state=pass"
        )
    return {
        f"{name}.cfg": (
            f"hostname {name}-sw\nvlan {vlan}\n name {name}-data\n"
            f"interface gigabitethernet1\n description host:{host}\n"
            f" switchport access vlan {vlan}\ninterface gigabitethernet2\n"
            f" description router:{name}-gw\n switchport trunk allowed vlan add {vlan}"
        ),
        f"{name}.uci": (
            f"config interface '{name}-data'\n option device 'eth0.{vlan}'\n"
            f" option proto 'static'\n option ip6addr '{address}1/64'\n"
            f"config service '{name}-gateway'\n option resolver '{site}-recursive'"
        ),
        f"{name}.pve": (
            f"host: {host}\nvm: {site}:{1000 + index}\n"
            f"    name {name}-workload\n    vmid {1000 + index}\n    storage {datastore}"
        ),
        f"{name}.pbs": (
            f"datastore: {datastore}\n    path /srv/{datastore}\n"
            f"    server {name}-shelf.{site}.example\n    network vlan-{vlan}\n"
            f"job: {name}-nightly\n    datastore {datastore}\n"
            f"    schedule {schedule:02}:20"
        ),
        f"{name}.compose.yaml": (
            f"name: {name}\nservices:\n  {service}:\n"
            f"    image: registry.example/{kind}/pipeline:{version}.{index % 7}\n"
            f"    networks: [{name}-data]\n    x-omnis:\n"
            f"      host: 'vm:{site}:{1000 + index}'\n      storage: [{datastore}]\n"
            f"networks:\n  {name}-data:\n    external: true"
        ),
        f"{name}.service": (
            f"[Unit]\nDescription=Process {description}\nAfter=network-online.target\n"
            f"[Service]\nUser=operations\nExecStart=/usr/local/bin/{kind} --queue {service}"
            f" --workdir /srv/{datastore}\nType=oneshot"
        ),
        f"{name}.zone": (
            f"$ORIGIN {site}.example.\n$TTL 300\n{name}-shelf 300 IN AAAA {address}20\n"
            f"{service} 300 IN AAAA {address}31\n{name}-gw 300 IN AAAA {address}1"
        ),
        f"{name}.md": (
            f"# {name} operating notes\nThe {rng.choice(report_owners)} uses this cell for {description}.\n"
            f"Batch closes at {15 + index % 4}:20 local. Confirm {tasks} completion from the last intake bulletin.\n"
            f"Preserve the last {7 + index % 5} runs on {datastore}; hand over deferred {tasks} separately.\n"
            f"During change {2400 + index}, test via {name}-gw and inspect the route before starting the next batch."
        ),
        f"{name}.csv": (
            f"site,asset,role,state\n{site},{host},hypervisor,active\n"
            f"{site},{datastore},storage,active\n{site},{service},application,active"
        ),
        f"{name}.log": "\n".join(events),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--tier", choices=TIERS, default="smoke")
    parser.add_argument("--seed", type=int, default=1701)
    args = parser.parse_args()
    if args.output.exists() and any(args.output.iterdir()):
        parser.error("Choose a new or empty output directory")
    for snapshot, manifest in generate(args.output, args.tier, args.seed).items():
        print(f"{snapshot}: {manifest['estimatedTokens']:,} estimated o200k_base tokens")


if __name__ == "__main__":
    main()

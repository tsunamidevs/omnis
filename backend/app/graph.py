import csv
import io
import json
import re
from collections import defaultdict, deque
from collections.abc import Mapping

import yaml

from .corpus import Corpus, Source, sha256
from .models import Graph, InfraEdge, InfraNode, SourceRef

DEPENDENCY_KINDS = {"runs_on", "depends_on", "uses_storage", "resolves_via", "backed_up_by"}
TYPES = {
    "site", "switch", "router", "host", "vm", "container", "application", "network",
    "datastore", "dns", "backup_job",
}


class GraphBuilder:
    def __init__(self):
        self.nodes: dict[str, InfraNode] = {}
        self.edges: dict[str, InfraEdge] = {}

    def node(self, kind, name, ref, **attributes):
        node_id = f"{kind}:{name}"
        node = self.nodes.get(node_id)
        if node is None:
            self.nodes[node_id] = InfraNode(
                id=node_id, kind=kind, label=name, attributes=attributes, evidence=[ref],
            )
        else:
            if ref not in node.evidence:
                node.evidence.append(ref)
            node.attributes.update(attributes)
        return node_id

    def edge(self, source, target, kind, ref, status="observed", notes=None):
        edge_id = "edge-" + sha256(f"{source}\0{kind}\0{target}")[:24]
        edge = self.edges.get(edge_id)
        if edge is None:
            self.edges[edge_id] = InfraEdge(
                id=edge_id, source=source, to=target, kind=kind,
                status=status, evidence=[ref], notes=notes,
            )
        else:
            if ref not in edge.evidence:
                edge.evidence.append(ref)
            if edge.status != status or edge.notes != notes:
                edge.status = "conflicting"
                if edge.notes != notes:
                    edge.notes = None
        return edge_id

    def graph(self):
        return Graph(
            nodes=sorted(self.nodes.values(), key=lambda node: node.id),
            edges=sorted(self.edges.values(), key=lambda edge: edge.id),
        )


def ref(source, line, end=None):
    return SourceRef(sourceId=source.document.id, startLine=line, endLine=end or line)


def switch(builder: GraphBuilder, source: Source):
    device = None
    line_ref = None
    for line, text in enumerate(source.lines, 1):
        text = text.strip()
        evidence = ref(source, line)
        if match := re.fullmatch(r"hostname\s+(\S+)", text):
            device = builder.node("switch", match[1], evidence)
            line_ref = None
        elif match := re.fullmatch(r"vlan\s+(\d+)", text):
            builder.node("network", f"vlan-{match[1]}", evidence)
        elif match := re.fullmatch(r"interface\s+(\S+)", text):
            line_ref = line
        elif device and line_ref:
            evidence = ref(source, line_ref, line)
            if match := re.search(r"description\s+(?:.*\|\s*)?(host|router|provider):(\S+)", text):
                kind = "host" if match[1] == "provider" else match[1]
                target = builder.node(kind, match[2], evidence)
                builder.edge(device, target, "connected_to", evidence)
            elif match := re.fullmatch(r"switchport (?:trunk allowed vlan add|access vlan)\s+([\d,]+)", text):
                for vlan in match[1].split(","):
                    target = builder.node("network", f"vlan-{vlan}", evidence)
                    builder.edge(device, target, "member_of", evidence)


def uci(builder: GraphBuilder, source: Source):
    current = None
    for line, text in enumerate(source.lines, 1):
        evidence = ref(source, line)
        if match := re.fullmatch(r"config (interface|service) '([^']+)'", text.strip()):
            current = builder.node("network" if match[1] == "interface" else "router", match[2], evidence)
        elif current and (match := re.fullmatch(r"option resolver '([^']+)'", text.strip())):
            target = builder.node("dns", match[1], evidence)
            builder.edge(current, target, "resolves_via", evidence)


def virtualization(builder: GraphBuilder, source: Source):
    sections = {"host": "host", "vm": "vm", "datastore": "datastore", "job": "backup_job"}
    current = host = None
    for line, text in enumerate(source.lines, 1):
        evidence = ref(source, line)
        if match := re.fullmatch(r"(host|vm|datastore|job):\s+(\S+)", text):
            current = builder.node(sections[match[1]], match[2], evidence)
            if match[1] == "host":
                host = current
            elif match[1] == "vm" and host:
                builder.edge(current, host, "runs_on", evidence)
        elif current and (match := re.fullmatch(r"\s+(storage|datastore|network|server|name|path)\s+(\S+)", text)):
            field, value = match.groups()
            if field in {"name", "path"}:
                builder.nodes[current].attributes[field] = value
                builder.nodes[current].evidence.append(evidence)
            elif field == "storage":
                target = builder.node("datastore", value, evidence)
                builder.edge(current, target, "uses_storage", evidence)
            elif field == "datastore":
                target = builder.node("datastore", value, evidence)
                builder.edge(current, target, "uses_storage", evidence)
            elif field == "server":
                target = builder.node("host", value, evidence)
                builder.edge(current, target, "runs_on", evidence)
            else:
                target = builder.node("network", value, evidence)
                builder.edge(current, target, "depends_on", evidence)


def mappings(value):
    return value if isinstance(value, Mapping) else {}


def strings(values):
    if isinstance(values, Mapping):
        values = values.keys()
    elif not isinstance(values, list):
        return []
    return [value for value in values if isinstance(value, str) and value]


def compose(builder: GraphBuilder, source: Source):
    try:
        document = mappings(yaml.safe_load(source.text))
    except (yaml.YAMLError, RecursionError):
        return
    starts = {}
    for line, text in enumerate(source.lines, 1):
        if match := re.fullmatch(r" {2}([\w.-]+):\s*(?:#.*)?", text):
            starts.setdefault(match[1], line)

    for name, definition in mappings(document.get("services")).items():
        if not isinstance(name, str) or name not in starts:
            continue
        start = starts[name]
        end = start
        while end < len(source.lines):
            next_line = source.lines[end]
            if next_line.strip() and not next_line.startswith("    "):
                break
            end += 1
        evidence = ref(source, start, end)
        current = builder.node("container", name, evidence)
        definition = mappings(definition)
        for dependency in strings(definition.get("depends_on")):
            target = builder.node("container", dependency, evidence)
            builder.edge(current, target, "depends_on", evidence)
        for network in strings(definition.get("networks")):
            target = builder.node("network", network, evidence)
            builder.edge(current, target, "member_of", evidence)

        declared = mappings(definition.get("x-omnis"))
        if isinstance(declared.get("host"), str):
            kind, _, name = declared["host"].partition(":")
            target = builder.node(kind, name, evidence) if kind in {"host", "vm"} and name else None
            if target:
                builder.edge(current, target, "runs_on", evidence)
        for field, status in (
            ("storage", "observed"), ("storageAlternatives", "observed"),
            ("unknownDependencies", "inferred"),
        ):
            for storage in strings(declared.get(field)):
                target = builder.node("datastore", storage, evidence)
                notes = "alternative:storage" if field == "storageAlternatives" else None
                builder.edge(current, target, "uses_storage", evidence, status=status, notes=notes)


def systemd(builder: GraphBuilder, source: Source):
    if not source.lines:
        return
    name, _, suffix = source.document.relativePath.rsplit("/", 1)[-1].rpartition(".")
    kind = "backup_job" if suffix == "timer" else "application"
    current = builder.node(kind, name, ref(source, 1, len(source.lines)))
    for line, text in enumerate(source.lines, 1):
        field, _, value = text.partition("=")
        evidence = ref(source, line)
        if field == "Requires":
            for service in value.split():
                if service.endswith(".service"):
                    target = builder.node("application", service.removesuffix(".service"), evidence)
                    builder.edge(current, target, "depends_on", evidence)
        elif kind == "backup_job" and field == "Unit" and value.endswith(".service"):
            target = builder.node("application", value.removesuffix(".service"), evidence)
            builder.edge(current, target, "provides", evidence)
        elif field in {"Description", "OnCalendar"}:
            builder.nodes[current].attributes[field] = value
        elif field == "ExecStart" and (match := re.search(r"--lookup\s+(\S+)", value)):
            target = builder.node("dns", match[1], evidence)
            builder.edge(current, target, "resolves_via", evidence)


def dns(builder: GraphBuilder, source: Source):
    origin = ""
    for line, text in enumerate(source.lines, 1):
        if match := re.fullmatch(r"\$ORIGIN\s+(\S+)", text):
            origin = match[1].rstrip(".")
        elif match := re.fullmatch(r"(\S+)\s+(?:\d+\s+)?IN\s+(A|AAAA|CNAME)\s+(\S+)", text):
            evidence = ref(source, line)
            owner = match[1].rstrip(".")
            owner = f"{owner}.{origin}" if origin and not match[1].endswith(".") else owner
            node = builder.node("dns", owner, evidence, address=match[3])
            if match[2] == "CNAME":
                target = builder.node("dns", match[3].rstrip("."), evidence)
                builder.edge(node, target, "resolves_via", evidence)


def inventory(builder: GraphBuilder, source: Source):
    rows = []
    if source.document.kind == "csv":
        reader = csv.DictReader(io.StringIO(source.text))
        try:
            for row in reader:
                rows.append((row, ref(source, reader.line_num)))
        except csv.Error:
            return
    elif source.lines:
        try:
            document = mappings(json.loads(source.text))
        except (ValueError, RecursionError):
            return
        registration = document.get("registration")
        if isinstance(registration, list):
            for row in registration:
                rows.append((
                    {**mappings(row), "site": document.get("site")},
                    ref(source, 1, len(source.lines)),
                ))
    for row, evidence in rows:
        site, asset, role = (row.get(field) for field in ("site", "asset", "role"))
        if not all(isinstance(value, str) and value for value in (site, asset, role)):
            continue
        kind = {"hypervisor": "host", "storage": "datastore"}.get(role, "application")
        location = builder.node("site", site, evidence)
        node = builder.node(kind, asset, evidence, inventoryRole=role, inventoryState=row.get("state"))
        builder.edge(node, location, "member_of", evidence)


def log_events(builder: GraphBuilder, source: Source):
    for line, text in enumerate(source.lines, 1):
        fields = text.split()
        if len(fields) < 3 or not re.match(r"^\d{4}-\d{2}-\d{2}T", fields[0]):
            continue
        stamp, producer, *details = fields
        values = dict(item.split("=", 1) for item in details if "=" in item)
        evidence = ref(source, line)
        if producer == "pbs" and values.get("job") and values.get("datastore"):
            job = builder.node("backup_job", values["job"], evidence)
            storage = builder.node("datastore", values["datastore"], evidence)
            builder.edge(job, storage, "uses_storage", evidence)
            node = builder.nodes[job]
        elif values.get("state") and f"container:{producer}" in builder.nodes:
            node_id = builder.node("container", producer, evidence)
            node = builder.nodes[node_id]
        elif values.get("error") and producer != "pbs":
            node_id = builder.node("application", producer, evidence)
            node = builder.nodes[node_id]
        else:
            continue
        event = {field: values[field] for field in ("state", "error", "reason") if field in values}
        current = node.attributes.get("latestEvent")
        if not isinstance(current, dict) or stamp >= current["at"]:
            node.attributes["latestEvent"] = {"at": stamp, **event}


def register_note(builder: GraphBuilder, source: Source):
    site = None
    for line, text in enumerate(source.lines, 1):
        evidence = ref(source, line)
        if match := re.fullmatch(r"# ([\w-]+) equipment registration", text):
            site = builder.node("site", match[1].lower(), evidence)
        elif site and (match := re.fullmatch(
            r"Fern Trial (ingest appliance|reviewer) ([\w-]+) .+?(in service|inactive)\.", text,
        )):
            asset = builder.node(
                "application", match[2], evidence, inventoryRole=match[1],
                inventoryState="active" if match[3] == "in service" else "inactive",
            )
            builder.edge(asset, site, "member_of", evidence)


PARSERS = {
    "switch": switch, "openwrt": uci, "proxmox": virtualization, "pbs": virtualization,
    "yaml": compose, "systemd": systemd, "dns": dns, "csv": inventory, "json": inventory,
    "log": log_events, "markdown": register_note,
}


def parse_graph(corpus: Corpus) -> Graph:
    builder = GraphBuilder()
    for source in corpus.sources:
        parser = PARSERS.get(source.document.kind)
        if parser:
            parser(builder, source)
    return builder.graph()


def impact(graph: Graph, snapshot_id: str, node_id: str):
    if node_id not in {node.id for node in graph.nodes}:
        raise ValueError(f"Unknown graph node {node_id}")

    outgoing = defaultdict(list)
    incoming = defaultdict(list)
    for edge in graph.edges:
        if edge.kind in DEPENDENCY_KINDS:
            outgoing[edge.source].append(edge)
            incoming[edge.to].append(edge)

    down = {node_id}
    paths = {node_id: []}
    queue = deque([node_id])
    while queue:
        failed = queue.popleft()
        for edge in incoming[failed]:
            if edge.status != "observed" or edge.source in down:
                continue
            if edge.notes and edge.notes.startswith("alternative:"):
                alternatives = [candidate for candidate in outgoing[edge.source] if candidate.notes == edge.notes]
                if any(candidate.to not in down or candidate.status != "observed" for candidate in alternatives):
                    continue
            down.add(edge.source)
            paths[edge.source] = [edge.id, *paths[failed]]
            queue.append(edge.source)

    unknown, resilient = set(), set()
    for failed in down:
        for edge in incoming[failed]:
            if edge.source in down:
                continue
            if edge.status != "observed":
                unknown.add(edge.source)
            elif edge.notes and edge.notes.startswith("alternative:"):
                alternatives = [candidate for candidate in outgoing[edge.source] if candidate.notes == edge.notes]
                if any(candidate.status == "observed" and candidate.to not in down for candidate in alternatives):
                    resilient.add(edge.source)
                else:
                    unknown.add(edge.source)

    # Uncertain outages can propagate through documented or uncertain dependents.
    queue = deque(sorted(unknown))
    while queue:
        for edge in incoming[queue.popleft()]:
            if edge.source in down or edge.source in unknown:
                continue
            if edge.status == "observed" and edge.notes and edge.notes.startswith("alternative:"):
                alternatives = [candidate for candidate in outgoing[edge.source] if candidate.notes == edge.notes]
                if any(candidate.status == "observed" and candidate.to not in down | unknown for candidate in alternatives):
                    continue
            unknown.add(edge.source)
            queue.append(edge.source)

    direct = sorted(node for node, path in paths.items() if len(path) == 1)
    indirect = sorted(node for node, path in paths.items() if len(path) > 1)
    return {
        "snapshotId": snapshot_id, "nodeId": node_id, "direct": direct,
        "indirect": indirect, "resilient": sorted(resilient - unknown), "unknown": sorted(unknown),
        "paths": [{"nodeId": node, "edgeIds": paths[node]} for node in direct + indirect],
    }

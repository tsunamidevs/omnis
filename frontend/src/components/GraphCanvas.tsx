"use client";

import { useMemo, type CSSProperties } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";

import { formatInt } from "../lib/format";
import type {
  AnalysisResult,
  EdgeStatus,
  InfraEdge,
  InfraNode,
  Finding,
  SelectedEdgeInfo,
} from "../lib/types";
import { KindGlyph } from "./badges";

interface InfraNodeData extends Record<string, unknown> {
  label: string;
  kind: string;
  site: string;
  siteName: string;
  siteShort: string;
  findingCount: number;
  hasConflict: boolean;
  cited: boolean;
  dimmed: boolean;
}

interface SiteGroupData extends Record<string, unknown> {
  site: string;
  siteName: string;
  nodeCount: number;
  edgeCount: number;
  kinds: [string, number][];
  memberIds: string[];
  findingCount: number;
  citedCount: number;
  dimmed: boolean;
}

interface FlowEdgeData extends Record<string, unknown> {
  status: EdgeStatus;
  kinds: string[];
  count: number;
  edgeIds: string[];
}

const KIND_RANK = [
  "switch",
  "router",
  "network",
  "host",
  "datastore",
  "vm",
  "container",
  "application",
  "dns",
  "backup-job",
];

const STATUS_PRIORITY: Record<EdgeStatus, number> = {
  observed: 1,
  inferred: 2,
  conflicting: 3,
};

function siteOf(node: InfraNode): string {
  return String(node.attributes.site ?? "unassigned");
}

function siteNameOf(node: InfraNode): string {
  return String(node.attributes.siteName ?? siteOf(node));
}

function shortSiteName(name: string): string {
  const initials = name
    .split(/\s+/)
    .map((part) => part.charAt(0))
    .join("");
  return initials.slice(0, 3).toUpperCase() || "?";
}

function groupId(site: string): string {
  return `group-${site}`;
}

function edgeStyle(status: EdgeStatus): CSSProperties {
  const color =
    status === "observed"
      ? "color-mix(in srgb, var(--observed) 62%, var(--border-strong))"
      : `var(--${status})`;
  return {
    stroke: color,
    strokeWidth: status === "conflicting" ? 1.9 : status === "inferred" ? 1.5 : 1.1,
    strokeDasharray:
      status === "observed" ? undefined : status === "inferred" ? "5 3" : "2 2",
  };
}

function InfraNodeView({ data, selected }: NodeProps) {
  const node = data as unknown as InfraNodeData;
  return (
    <div
      className={`relative flex w-[168px] flex-col justify-center rounded-sm border bg-panel px-2 py-1.5 transition-opacity ${
        selected
          ? "border-accent shadow-[0_0_0_1px_var(--accent)]"
          : node.cited
            ? "border-inferred shadow-[0_0_0_1px_var(--inferred)]"
            : "border-border-strong"
      } ${node.dimmed ? "opacity-20" : ""}`}
    >
      <Handle type="target" position={Position.Left} />
      <div className="flex items-center gap-1.5">
        <KindGlyph kind={node.kind} />
        <span className="truncate text-[11px] font-semibold leading-4 text-fg">
          {node.label}
        </span>
        {node.hasConflict && (
          <span
            className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-conflicting"
            title="Has conflicting evidence"
          />
        )}
      </div>
      <div className="mt-0.5 flex items-center justify-between gap-1 text-[9px] uppercase tracking-wide text-faint">
        <span className="truncate">{node.kind}</span>
        {node.cited && <span className="shrink-0 text-inferred">cited</span>}
        <span className="shrink-0" title={node.siteName}>
          {node.siteShort}
        </span>
      </div>
      {node.findingCount > 0 && (
        <div className="mt-0.5 text-[9px] leading-3 text-inferred">
          {node.findingCount} finding{node.findingCount > 1 ? "s" : ""}
        </div>
      )}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

function SiteGroupView({ data, selected }: NodeProps) {
  const group = data as unknown as SiteGroupData;
  return (
    <div
      className={`w-[280px] rounded-sm border bg-panel-2 px-3 py-2 transition-opacity ${
        selected ? "border-accent" : "border-border-strong"
      } ${group.dimmed ? "opacity-20" : ""}`}
    >
      <Handle type="target" position={Position.Left} />
      <div className="flex items-center justify-between">
        <span className="label">site</span>
        <span className="mono text-2xs text-faint">
          {group.nodeCount} nodes · {group.edgeCount} links
        </span>
      </div>
      <div className="mt-0.5 text-sm font-semibold text-fg">{group.siteName}</div>
      <div className="mt-1 flex flex-wrap gap-1">
        {group.kinds.slice(0, 5).map(([kind, count]) => (
          <span key={kind} className="chip border-border text-faint">
            {kind} {count}
          </span>
        ))}
        {group.kinds.length > 5 && (
          <span className="chip border-border text-faint">
            +{group.kinds.length - 5}
          </span>
        )}
      </div>
      {(group.findingCount > 0 || group.citedCount > 0) && (
        <div className="mt-1 flex flex-wrap gap-1">
          {group.findingCount > 0 && (
            <span className="chip border-inferred/40 text-inferred">
              {group.findingCount} finding{group.findingCount === 1 ? "" : "s"}
            </span>
          )}
          {group.citedCount > 0 && (
            <span className="chip border-observed/40 text-observed">
              {group.citedCount} cited
            </span>
          )}
        </div>
      )}
      <div className="mt-1.5 text-2xs text-faint">click to drill in</div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = {
  infra: InfraNodeView,
  siteGroup: SiteGroupView,
} satisfies NodeTypes;

const KIND_MINIMAP_COLOR: Record<string, string> = {
  switch: "var(--accent)",
  router: "var(--accent)",
  network: "var(--unknown)",
  host: "var(--observed)",
  datastore: "var(--inferred)",
  vm: "var(--muted)",
  container: "var(--muted)",
  application: "var(--conflicting)",
  dns: "var(--unknown)",
  "backup-job": "var(--inferred)",
};

function buildGraph(
  analysis: AnalysisResult,
  groupBySite: boolean,
  siteFilter: string | null,
  selectedNodeId: string | null,
  selectedEdgeId: string | null,
  matchedIds: Set<string> | null,
): { nodes: Node[]; edges: Edge[] } {
  const nodeById = new Map(analysis.nodes.map((node) => [node.id, node]));
  const sites = new Map<string, InfraNode[]>();
  for (const node of analysis.nodes) {
    const site = siteOf(node);
    const list = sites.get(site) ?? [];
    list.push(node);
    sites.set(site, list);
  }

  const grouped = groupBySite && !siteFilter;
  const nodes: Node[] = [];

  if (grouped) {
    let index = 0;
    for (const [site, members] of sites) {
      const memberIds = new Set(members.map((member) => member.id));
      const internalEdges = analysis.edges.filter(
        (edge) => memberIds.has(edge.from) && memberIds.has(edge.to),
      );
      const kindCounts = new Map<string, number>();
      for (const member of members) {
        kindCounts.set(member.kind, (kindCounts.get(member.kind) ?? 0) + 1);
      }
      const dimmed =
        matchedIds !== null &&
        !members.some((member) => matchedIds.has(member.id));
      nodes.push({
        id: groupId(site),
        type: "siteGroup",
        position: { x: 60 + (index % 4) * 360, y: 160 + Math.floor(index / 4) * 220 },
        data: {
          site,
          siteName: siteNameOf(members[0]),
          nodeCount: members.length,
          edgeCount: internalEdges.length,
          kinds: [...kindCounts.entries()].sort((a, b) => b[1] - a[1]),
          memberIds: [...memberIds],
          findingCount: 0,
          citedCount: 0,
          dimmed,
        } satisfies SiteGroupData,
      });
      index += 1;
    }
  } else {
    const entries = siteFilter
      ? [...sites.entries()].filter(([site]) => site === siteFilter)
      : [...sites.entries()];
    const visibleCount = entries.reduce((sum, [, members]) => sum + members.length, 0);
    // A deterministic auto-layout: more columns as the drilled-in site grows,
    // capped so a single node stays readable at the default zoom.
    const columns = siteFilter
      ? Math.min(7, Math.max(3, Math.ceil(Math.sqrt(visibleCount))))
      : 3;
    entries.forEach(([, members], siteIndex) => {
      const sorted = [...members].sort((a, b) => {
        const rankA = KIND_RANK.indexOf(a.kind);
        const rankB = KIND_RANK.indexOf(b.kind);
        if (rankA !== rankB) return (rankA === -1 ? 99 : rankA) - (rankB === -1 ? 99 : rankB);
        return a.label.localeCompare(b.label);
      });
      sorted.forEach((member, index) => {
        const column = index % columns;
        const row = Math.floor(index / columns);
        const x = siteFilter
          ? 60 + column * 220
          : 40 + siteIndex * 560 + column * 188;
        const y = siteFilter ? 40 + row * 105 : 40 + row * 100;
        const dimmed = matchedIds !== null && !matchedIds.has(member.id);
        nodes.push({
          id: member.id,
          type: "infra",
          position: { x, y },
          data: {
            label: member.label,
            kind: member.kind,
            site: siteOf(member),
            siteName: siteNameOf(member),
            siteShort: shortSiteName(siteNameOf(member)),
            findingCount: 0,
            hasConflict: false,
            cited: false,
            dimmed,
          } satisfies InfraNodeData,
        });
      });
    });
  }

  const dimmedById = new Map(nodes.map((node) => [node.id, Boolean((node.data as { dimmed?: boolean }).dimmed)]));

  const edges: Edge[] = [];
  if (grouped) {
    const aggregates = new Map<
      string,
      {
        from: string;
        to: string;
        status: EdgeStatus;
        kinds: Set<string>;
        edgeIds: string[];
      }
    >();
    for (const edge of analysis.edges) {
      const fromNode = nodeById.get(edge.from);
      const toNode = nodeById.get(edge.to);
      if (!fromNode || !toNode) continue;
      const from = groupId(siteOf(fromNode));
      const to = groupId(siteOf(toNode));
      if (from === to) continue;
      const key = `${from}->${to}`;
      const existing = aggregates.get(key);
      if (existing) {
        existing.edgeIds.push(edge.id);
        existing.kinds.add(edge.kind);
        if (STATUS_PRIORITY[edge.status] > STATUS_PRIORITY[existing.status]) {
          existing.status = edge.status;
        }
      } else {
        aggregates.set(key, {
          from,
          to,
          status: edge.status,
          kinds: new Set([edge.kind]),
          edgeIds: [edge.id],
        });
      }
    }
    for (const aggregate of aggregates.values()) {
      const id = `agg-${aggregate.from}-${aggregate.to}`;
      const dimmed = dimmedById.get(aggregate.from) && dimmedById.get(aggregate.to);
      const data: FlowEdgeData = {
        status: aggregate.status,
        kinds: [...aggregate.kinds],
        count: aggregate.edgeIds.length,
        edgeIds: aggregate.edgeIds,
      };
      edges.push({
        id,
        source: aggregate.from,
        target: aggregate.to,
        type: "default",
        style: {
          ...edgeStyle(aggregate.status),
          opacity: dimmed ? 0.15 : 1,
          ...(selectedEdgeId === id ? { strokeWidth: 2.6 } : {}),
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color:
            aggregate.status === "observed"
              ? "color-mix(in srgb, var(--observed) 62%, var(--border-strong))"
              : `var(--${aggregate.status})`,
          width: 14,
          height: 14,
        },
        label: aggregate.edgeIds.length > 1 ? `${aggregate.edgeIds.length} links` : undefined,
        labelStyle: { fontSize: 8, fill: "var(--muted)" },
        labelBgStyle: { fill: "var(--bg)" },
        data,
      });
    }
  } else {
    for (const edge of analysis.edges) {
      if (!nodeById.has(edge.from) || !nodeById.has(edge.to)) continue;
      if (
        siteFilter &&
        (siteOf(nodeById.get(edge.from) as InfraNode) !== siteFilter ||
          siteOf(nodeById.get(edge.to) as InfraNode) !== siteFilter)
      ) {
        continue;
      }
      const dimmed = dimmedById.get(edge.from) && dimmedById.get(edge.to);
      const data: FlowEdgeData = {
        status: edge.status,
        kinds: [edge.kind],
        count: 1,
        edgeIds: [edge.id],
      };
      edges.push({
        id: edge.id,
        source: edge.from,
        target: edge.to,
        type: "default",
        style: {
          ...edgeStyle(edge.status),
          opacity: dimmed ? 0.15 : 1,
          ...(selectedEdgeId === edge.id ? { strokeWidth: 2.6 } : {}),
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color:
            edge.status === "observed"
              ? "color-mix(in srgb, var(--observed) 62%, var(--border-strong))"
              : `var(--${edge.status})`,
          width: 14,
          height: 14,
        },
        label: edge.status === "observed" ? undefined : edge.kind,
        labelStyle: { fontSize: 8, fill: "var(--muted)" },
        labelBgStyle: { fill: "var(--bg)" },
        data,
      });
    }
  }

  return { nodes, edges };
}

function GraphCanvasInner({
  analysis,
  findings,
  selectedNodeId,
  selectedEdgeId,
  search,
  groupBySite,
  siteFilter,
  citedNodeIds,
  onSelectNode,
  onSelectEdge,
  onDrillSite,
}: {
  analysis: AnalysisResult;
  findings: Finding[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  search: string;
  groupBySite: boolean;
  siteFilter: string | null;
  citedNodeIds?: string[];
  onSelectNode: (nodeId: string | null) => void;
  onSelectEdge: (edge: SelectedEdgeInfo | null) => void;
  onDrillSite: (site: string) => void;
}) {
  const { fitView } = useReactFlow();

  const matchedIds = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return null;
    const matched = new Set<string>();
    for (const node of analysis.nodes) {
      const haystack = [
        node.label,
        node.kind,
        ...Object.values(node.attributes).map((value) => String(value)),
      ]
        .join(" ")
        .toLowerCase();
      if (haystack.includes(query)) matched.add(node.id);
    }
    return matched;
  }, [analysis.nodes, search]);

  const { nodes, edges } = useMemo(
    () =>
      buildGraph(
        analysis,
        groupBySite,
        siteFilter,
        selectedNodeId,
        selectedEdgeId,
        matchedIds,
      ),
    [analysis, groupBySite, siteFilter, selectedNodeId, selectedEdgeId, matchedIds],
  );

  const cited = useMemo(() => new Set(citedNodeIds ?? []), [citedNodeIds]);

  const decoratedNodes = useMemo(
    () =>
      nodes.map((node) => {
        if (node.type === "siteGroup") {
          const group = node.data as unknown as SiteGroupData;
          const members = new Set(group.memberIds);
          const findingCount = findings.filter((finding) =>
            finding.affectedNodeIds.some((id) => members.has(id)),
          ).length;
          const citedCount = group.memberIds.filter((id) => cited.has(id)).length;
          return {
            ...node,
            data: { ...group, findingCount, citedCount },
          };
        }
        if (node.type !== "infra") return node;
        const data = node.data as unknown as InfraNodeData;
        const findingCount = findings.filter((finding) =>
          finding.affectedNodeIds.includes(node.id),
        ).length;
        const hasConflict = analysis.edges.some(
          (edge) =>
            edge.status === "conflicting" &&
            (edge.from === node.id || edge.to === node.id),
        );
        return {
          ...node,
          selected: node.id === selectedNodeId,
          data: { ...data, findingCount, hasConflict, cited: cited.has(node.id) },
        };
      }),
    [nodes, findings, analysis.edges, selectedNodeId, cited],
  );

  return (
    <div className="relative h-full w-full">
      <ReactFlow
        nodes={decoratedNodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodeClick={(_, node) => {
          if (node.type === "siteGroup") {
            onDrillSite(String((node.data as unknown as SiteGroupData).site));
          } else {
            onSelectNode(node.id);
          }
        }}
        onEdgeClick={(_, edge) => {
          const data = edge.data as unknown as FlowEdgeData | undefined;
          onSelectEdge({
            id: edge.id,
            status: data?.status ?? "observed",
            kinds: data?.kinds ?? [],
            count: data?.count ?? 1,
            edgeIds: data?.edgeIds ?? [edge.id],
          });
        }}
        onPaneClick={() => {
          onSelectNode(null);
          onSelectEdge(null);
        }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable
        fitView
        fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
        minZoom={0.12}
        maxZoom={1.6}
        proOptions={{ hideAttribution: false }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={18}
          size={1}
          color="var(--border)"
        />
        <Controls showInteractive={false} position="bottom-left" />
        <MiniMap
          pannable
          zoomable
          position="bottom-right"
          maskColor="color-mix(in srgb, var(--bg) 72%, transparent)"
          nodeColor={(node) => {
            if (node.type === "siteGroup") return "var(--border-strong)";
            const kind = (node.data as unknown as InfraNodeData).kind;
            return KIND_MINIMAP_COLOR[kind] ?? "var(--muted)";
          }}
        />
      </ReactFlow>

      <div className="pointer-events-none absolute right-3 top-3 flex gap-1.5">
        <button
          type="button"
          onClick={() => void fitView({ padding: 0.25, duration: 300, maxZoom: 1 })}
          className="pointer-events-auto rounded-sm border border-border bg-panel/95 px-2 py-1 text-2xs text-muted backdrop-blur transition-colors hover:border-border-strong hover:text-fg"
        >
          Fit all
        </button>
        <button
          type="button"
          disabled={!selectedNodeId}
          onClick={() => {
            if (!selectedNodeId) return;
            void fitView({
              nodes: [{ id: selectedNodeId }],
              padding: 2,
              duration: 300,
              maxZoom: 1.2,
            });
          }}
          className="pointer-events-auto rounded-sm border border-border bg-panel/95 px-2 py-1 text-2xs text-muted backdrop-blur transition-colors hover:border-border-strong hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
        >
          Focus selected
        </button>
      </div>

      <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-sm border border-border bg-panel/90 px-2 py-1 text-[9px] text-faint backdrop-blur">
        {formatInt(analysis.nodes.length)} nodes · {formatInt(analysis.edges.length)} typed edges
      </div>
    </div>
  );
}

export function GraphCanvas(props: {
  analysis: AnalysisResult;
  findings: Finding[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  search: string;
  groupBySite: boolean;
  siteFilter: string | null;
  citedNodeIds?: string[];
  onSelectNode: (nodeId: string | null) => void;
  onSelectEdge: (edge: SelectedEdgeInfo | null) => void;
  onDrillSite: (site: string) => void;
}) {
  return (
    <ReactFlowProvider>
      <GraphCanvasInner {...props} />
    </ReactFlowProvider>
  );
}

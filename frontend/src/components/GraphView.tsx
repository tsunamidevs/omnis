"use client";

import { useMemo, useState } from "react";
import type {
  AnalysisResult,
  Finding,
  SelectedEdgeInfo,
  SourceDocument,
  SourceRef,
} from "../lib/types";
import { GraphCanvas } from "./GraphCanvas";
import { NodeDetail } from "./NodeDetail";

function EdgeLegend() {
  return (
    <div className="flex items-center gap-3 text-2xs text-muted">
      <span className="flex items-center gap-1" title="Directly supported by source evidence">
        <svg width="20" height="6" aria-hidden>
          <line x1="0" y1="3" x2="20" y2="3" stroke="var(--observed)" strokeWidth="1.3" />
        </svg>
        observed
      </span>
      <span className="flex items-center gap-1" title="Derived or inferred, not directly observed">
        <svg width="20" height="6" aria-hidden>
          <line x1="0" y1="3" x2="20" y2="3" stroke="var(--inferred)" strokeWidth="1.5" strokeDasharray="5 3" />
        </svg>
        inferred
      </span>
      <span className="flex items-center gap-1" title="Sources disagree">
        <svg width="20" height="6" aria-hidden>
          <line x1="0" y1="3" x2="20" y2="3" stroke="var(--conflicting)" strokeWidth="1.9" strokeDasharray="2 2" />
        </svg>
        conflicting
      </span>
    </div>
  );
}

export function GraphView({
  analysis,
  findings,
  sources,
  selectedNodeId,
  citedNodeIds,
  onSelectNode,
  onOpenEvidence,
  onWhatIf,
  realGraph = false,
}: {
  analysis: AnalysisResult;
  findings: Finding[];
  sources: SourceDocument[];
  selectedNodeId: string | null;
  citedNodeIds?: string[];
  onSelectNode: (nodeId: string | null) => void;
  onOpenEvidence: (ref: SourceRef) => void;
  onWhatIf: (nodeId: string) => void;
  realGraph?: boolean;
}) {
  const [search, setSearch] = useState("");
  // Large real graphs start collapsed by site; the toggle still overrides it.
  const [groupOverride, setGroupOverride] = useState<boolean | null>(null);
  const groupBySite = groupOverride ?? analysis.nodes.length > 200;
  const [siteFilter, setSiteFilter] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<SelectedEdgeInfo | null>(null);

  const selectedNode = selectedNodeId
    ? (analysis.nodes.find((node) => node.id === selectedNodeId) ?? null)
    : null;

  const siteName = siteFilter
    ? String(
        analysis.nodes.find((node) => node.attributes.site === siteFilter)
          ?.attributes.siteName ?? siteFilter,
      )
    : null;

  const matchCount = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return null;
    return analysis.nodes.filter((node) =>
      [node.label, node.kind, ...Object.values(node.attributes).map(String)]
        .join(" ")
        .toLowerCase()
        .includes(query),
    ).length;
  }, [analysis.nodes, search]);

  const danglingEdges = useMemo(() => {
    const ids = new Set(analysis.nodes.map((node) => node.id));
    return analysis.edges.filter(
      (edge) => !ids.has(edge.from) || !ids.has(edge.to),
    ).length;
  }, [analysis.nodes, analysis.edges]);

  function selectNode(nodeId: string | null) {
    setSelectedEdge(null);
    onSelectNode(nodeId);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-border bg-panel px-3 py-2">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold text-fg">Infrastructure map</h2>
          <span className="chip border-border-strong text-faint">
            {analysis.nodes.length} nodes
          </span>
          <span className="chip border-border-strong text-faint">
            {analysis.edges.length} edges
          </span>
        </div>

        <div className="flex items-center gap-1 text-2xs text-muted">
          <button
            type="button"
            onClick={() => setSiteFilter(null)}
            className={siteFilter ? "text-accent hover:underline" : "text-fg"}
          >
            All sites
          </button>
          {siteFilter && (
            <>
              <span className="text-faint">/</span>
              <span className="text-fg">{siteName}</span>
              <button
                type="button"
                onClick={() => setSiteFilter(null)}
                className="ml-1 text-faint hover:text-fg"
                aria-label="Clear site filter"
              >
                ×
              </button>
            </>
          )}
        </div>

        <EdgeLegend />

        <div className="ml-auto flex items-center gap-2">
          <div className="relative">
            <svg
              viewBox="0 0 14 14"
              className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-faint"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
              aria-hidden
            >
              <circle cx="6" cy="6" r="4" />
              <path d="m9 9 3.5 3.5" />
            </svg>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search nodes…"
              aria-label="Search graph"
              className="h-7 w-[184px] rounded-sm border border-border bg-panel-2 pl-7 pr-2 text-2xs text-fg placeholder:text-faint focus:border-accent focus:outline-none"
            />
          </div>
          {matchCount !== null && (
            <span className="mono min-w-[3rem] text-2xs text-muted">
              {matchCount} match{matchCount === 1 ? "" : "es"}
            </span>
          )}
          <button
            type="button"
            aria-pressed={groupBySite}
            onClick={() => {
              const next = !groupBySite;
              setGroupOverride(next);
              if (!next) setSiteFilter(null);
            }}
            className={`h-7 rounded-sm border px-2 text-2xs transition-colors ${
              groupBySite
                ? "border-accent/50 bg-accent/10 text-accent"
                : "border-border text-muted hover:border-border-strong hover:text-fg"
            }`}
          >
            Group by site
          </button>
        </div>
        {danglingEdges > 0 && (
          <span className="chip border-danger/50 text-danger">
            {danglingEdges} dangling edge{danglingEdges === 1 ? "" : "s"} ignored
          </span>
        )}
      </div>

      <div className="relative min-h-0 flex-1">
        <GraphCanvas
          analysis={analysis}
          findings={findings}
          selectedNodeId={selectedNodeId}
          selectedEdgeId={selectedEdge?.id ?? null}
          search={search}
          groupBySite={groupBySite}
          siteFilter={siteFilter}
          citedNodeIds={citedNodeIds}
          onSelectNode={selectNode}
          onSelectEdge={setSelectedEdge}
          onDrillSite={(site) => {
            setGroupOverride(true);
            setSiteFilter(site);
            setSelectedEdge(null);
            onSelectNode(null);
          }}
        />
      </div>

      {(selectedNode || selectedEdge) && (
        <NodeDetail
          node={selectedNode}
          edge={selectedEdge}
          analysis={analysis}
          sources={sources}
          onOpenEvidence={onOpenEvidence}
          onSelectNode={selectNode}
          onWhatIf={onWhatIf}
          realGraph={realGraph}
          onClose={() => {
            setSelectedEdge(null);
            onSelectNode(null);
          }}
        />
      )}
    </div>
  );
}

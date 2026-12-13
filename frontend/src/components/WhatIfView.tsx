"use client";

import { useMemo, useState } from "react";
import { buildImpact } from "../lib/impact";
import type {
  AnalysisResult,
  InfraNode,
  SourceDocument,
  SourceRef,
} from "../lib/types";
import { KindGlyph, MockTag, SectionTitle, StatusBadge } from "./badges";

function NodeChip({
  node,
  onClick,
  tone = "default",
}: {
  node: InfraNode | undefined;
  onClick?: () => void;
  tone?: "default" | "muted";
}) {
  if (!node) return null;
  const className = `chip ${
    tone === "muted"
      ? "border-border text-faint"
      : "border-border-strong text-muted hover:border-accent hover:text-accent"
  }`;
  if (!onClick) {
    return <span className={className}>{node.label}</span>;
  }
  return (
    <button type="button" onClick={onClick} className={className}>
      <KindGlyph kind={node.kind} />
      {node.label}
    </button>
  );
}

export function WhatIfView({
  analysis,
  sources,
  rootNodeId,
  onRootChange,
  onSelectNode,
  onOpenEvidence,
  realGraph = false,
}: {
  analysis: AnalysisResult;
  sources: SourceDocument[];
  rootNodeId: string;
  onRootChange: (nodeId: string) => void;
  onSelectNode: (nodeId: string) => void;
  onOpenEvidence: (ref: SourceRef) => void;
  realGraph?: boolean;
}) {
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);

  const nodeById = useMemo(
    () => new Map(analysis.nodes.map((node) => [node.id, node])),
    [analysis.nodes],
  );
  const root = nodeById.get(rootNodeId);
  const impact = useMemo(
    () => buildImpact(analysis, rootNodeId),
    [analysis, rootNodeId],
  );

  const edgeById = useMemo(
    () => new Map(analysis.edges.map((edge) => [edge.id, edge])),
    [analysis.edges],
  );

  const pickerResults = useMemo(() => {
    const query = pickerQuery.trim().toLowerCase();
    const nodes = analysis.nodes.filter((node) =>
      query
        ? [node.label, node.kind, ...Object.values(node.attributes).map(String)]
            .join(" ")
            .toLowerCase()
            .includes(query)
        : true,
    );
    return nodes.slice(0, 8);
  }, [analysis.nodes, pickerQuery]);

  const traversed = analysis.edges.filter((edge) =>
    impact.traversedEdgeIds.includes(edge.id),
  );
  const statusCounts = {
    observed: traversed.filter((edge) => edge.status === "observed").length,
    inferred: traversed.filter((edge) => edge.status === "inferred").length,
    conflicting: traversed.filter((edge) => edge.status === "conflicting").length,
  };

  const indirectByDepth = useMemo(() => {
    const groups = new Map<number, string[]>();
    for (const nodeId of impact.indirectNodeIds) {
      const depth = impact.depthByNodeId[nodeId] ?? 0;
      const list = groups.get(depth) ?? [];
      list.push(nodeId);
      groups.set(depth, list);
    }
    return [...groups.entries()].sort((a, b) => a[0] - b[0]);
  }, [impact]);

  const totalAffected = impact.directNodeIds.length + impact.indirectNodeIds.length;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto scroll-thin">
      <div className="border-b border-border bg-panel px-3 py-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-xs font-semibold text-fg">What-if impact</h2>
          <span className="chip border-border-strong text-faint">deterministic graph estimate</span>
          {realGraph ? (
            <span className="chip border-border-strong text-faint">parsed from sources</span>
          ) : (
            <MockTag label="FIXTURE GRAPH" />
          )}
          <span className="ml-auto text-2xs text-faint">
            No changes are applied to any infrastructure.
          </span>
        </div>
        <p className="mt-1 max-w-[80ch] text-2xs leading-relaxed text-muted">
          Pick a system and the typed graph is traversed in the inverse edge
          direction (<span className="mono">depends_on</span> points from the
          dependent to its prerequisite). This is an estimate, not a packet
          simulator or a guarantee of real-world behavior.
        </p>
      </div>

      <div className="space-y-3 p-3">
        <section className="rounded-sm border border-border bg-panel">
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
            <span className="label">Failing system</span>
            {root ? (
              <span className="flex items-center gap-1.5 text-xs font-medium text-fg">
                <KindGlyph kind={root.kind} />
                {root.label}
                <span className="chip border-border-strong text-faint">{root.kind}</span>
                <span className="chip border-border-strong text-faint">
                  {String(root.attributes.siteName ?? "unassigned")}
                </span>
              </span>
            ) : (
              <span className="text-xs text-danger">Unknown node id: {rootNodeId}</span>
            )}
            <button
              type="button"
              onClick={() => onSelectNode(rootNodeId)}
              className="ml-auto rounded-sm border border-border px-2 py-0.5 text-2xs text-muted hover:border-accent hover:text-accent"
            >
              Show on graph
            </button>
          </div>
          <div className="relative px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="label shrink-0">Change</span>
              <input
                type="search"
                value={pickerQuery}
                onFocus={() => setPickerOpen(true)}
                onChange={(event) => {
                  setPickerQuery(event.target.value);
                  setPickerOpen(true);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setPickerOpen(false);
                  if (event.key === "Enter" && pickerResults[0]) {
                    onRootChange(pickerResults[0].id);
                    setPickerQuery("");
                    setPickerOpen(false);
                  }
                }}
                placeholder="Search a node to simulate…"
                aria-label="Search node for what-if analysis"
                className="h-7 min-w-0 flex-1 rounded-sm border border-border bg-panel-2 px-2 text-2xs text-fg placeholder:text-faint focus:border-accent focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setPickerOpen((open) => !open)}
                aria-expanded={pickerOpen}
                className="h-7 rounded-sm border border-border px-2 text-2xs text-muted hover:text-fg"
              >
                {pickerOpen ? "Hide" : "Browse"}
              </button>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              <span className="text-[9px] uppercase tracking-wide text-faint">quick</span>
              {["sw-core-02", "nas-01", "pbs-01", "pve-01", "san-01"].map((nodeId) => {
                const node = nodeById.get(nodeId);
                if (!node) return null;
                return (
                  <button
                    key={nodeId}
                    type="button"
                    onClick={() => onRootChange(nodeId)}
                    className={`chip ${
                      nodeId === rootNodeId
                        ? "border-accent/60 bg-accent/10 text-accent"
                        : "border-border-strong text-muted hover:border-accent hover:text-accent"
                    }`}
                  >
                    {node.label}
                  </button>
                );
              })}
            </div>
            {pickerOpen && (
              <ul className="mt-2 max-h-[220px] overflow-y-auto rounded-sm border border-border bg-panel-2 p-1 scroll-thin">
                {pickerResults.length === 0 && (
                  <li className="px-2 py-1 text-2xs text-faint">No nodes match.</li>
                )}
                {pickerResults.map((node) => (
                  <li key={node.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onRootChange(node.id);
                        setPickerQuery("");
                        setPickerOpen(false);
                      }}
                      className="flex w-full items-center gap-1.5 rounded-sm px-2 py-1 text-left text-2xs hover:bg-panel"
                    >
                      <KindGlyph kind={node.kind} />
                      <span className="truncate text-fg">{node.label}</span>
                      <span className="text-faint">{node.kind}</span>
                      <span className="ml-auto truncate text-faint">
                        {String(node.attributes.siteName ?? "")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {[
            { label: "Direct dependents", value: impact.directNodeIds.length, tone: "text-accent" },
            { label: "Indirectly affected", value: impact.indirectNodeIds.length, tone: "text-inferred" },
            { label: "Candidate alt. paths", value: impact.alternatePaths.length, tone: "text-observed" },
            { label: "Recorded unknowns", value: impact.unknowns.length, tone: "text-unknown" },
          ].map((metric) => (
            <div key={metric.label} className="rounded-sm border border-border bg-panel px-3 py-2">
              <div className={`mono text-lg leading-6 ${metric.tone}`}>{metric.value}</div>
              <div className="text-2xs text-muted">{metric.label}</div>
            </div>
          ))}
        </div>

        <section className="rounded-sm border border-border bg-panel p-3">
          <SectionTitle title="Propagation" count={totalAffected} />
          <div className="mt-2 flex h-2 overflow-hidden rounded-sm border border-border bg-panel-2">
            {totalAffected > 0 ? (
              <>
                <div
                  className="bg-accent"
                  style={{ width: `${(impact.directNodeIds.length / totalAffected) * 100}%` }}
                  title={`${impact.directNodeIds.length} direct`}
                />
                <div
                  className="bg-inferred"
                  style={{ width: `${(impact.indirectNodeIds.length / totalAffected) * 100}%` }}
                  title={`${impact.indirectNodeIds.length} indirect`}
                />
              </>
            ) : (
              <div className="w-full hatch" />
            )}
          </div>
          <div className="mt-1 flex items-center gap-3 text-[10px] text-faint">
            <span className="flex items-center gap-1"><span className="h-2 w-2 bg-accent" /> direct</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 bg-inferred" /> indirect</span>
            <span className="ml-auto">{traversed.length} edges traversed</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {(["observed", "inferred", "conflicting"] as const).map((status) => (
              <span key={status} className="flex items-center gap-1 text-2xs text-muted">
                <StatusBadge status={status} label={`${status} ${statusCounts[status]}`} />
              </span>
            ))}
          </div>
        </section>

        <div className="grid gap-3 lg:grid-cols-2">
          <section className="rounded-sm border border-border bg-panel p-3">
            <SectionTitle title="Directly affected" count={impact.directNodeIds.length} />
            <div className="mt-2 flex flex-wrap gap-1">
              {impact.directNodeIds.length === 0 && (
                <p className="text-2xs text-faint">
                  No dependents found in the typed graph. That is not proof that
                  nothing depends on this system.
                </p>
              )}
              {impact.directNodeIds.map((nodeId) => (
                <NodeChip key={nodeId} node={nodeById.get(nodeId)} onClick={() => onSelectNode(nodeId)} />
              ))}
            </div>
          </section>

          <section className="rounded-sm border border-border bg-panel p-3">
            <SectionTitle title="Indirectly affected" count={impact.indirectNodeIds.length} />
            <div className="mt-2 space-y-2">
              {indirectByDepth.length === 0 && (
                <p className="text-2xs text-faint">No indirect dependents.</p>
              )}
              {indirectByDepth.map(([depth, nodeIds]) => (
                <div key={depth}>
                  <div className="mono text-[10px] text-faint">depth {depth}</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {nodeIds.map((nodeId) => (
                      <NodeChip key={nodeId} node={nodeById.get(nodeId)} onClick={() => onSelectNode(nodeId)} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          <section className="rounded-sm border border-border bg-panel p-3">
            <SectionTitle title="Redundant / alternate paths" count={impact.alternatePaths.length} />
            <ul className="mt-2 space-y-1">
              {impact.alternatePaths.length === 0 && (
                <li className="text-2xs text-faint">
                  No candidate alternate infrastructure path found from the affected nodes.
                </li>
              )}
              {impact.alternatePaths.map((path) => {
                const edge = edgeById.get(path.edgeId);
                return (
                  <li
                    key={`${path.nodeId}-${path.viaNodeId}`}
                    className="flex flex-wrap items-center gap-1.5 rounded-sm border border-border bg-panel-2/40 px-2 py-1 text-2xs"
                  >
                    <span className="text-fg">{nodeById.get(path.nodeId)?.label ?? path.nodeId}</span>
                    <span className="text-faint">→</span>
                    <span className="text-fg">{nodeById.get(path.viaNodeId)?.label ?? path.viaNodeId}</span>
                    {edge && <StatusBadge status={edge.status} />}
                    <span className="ml-auto text-[9px] text-faint">candidate, not a guarantee</span>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="rounded-sm border border-border bg-panel p-3">
            <SectionTitle title="Unknowns" count={impact.unknowns.length} />
            <ul className="mt-2 space-y-1">
              {impact.unknowns.length === 0 && (
                <li className="text-2xs text-faint">No uncertainty recorded for this traversal.</li>
              )}
              {impact.unknowns.map((unknown, index) => (
                <li key={index} className="flex gap-1.5 text-2xs leading-relaxed text-muted">
                  <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-inferred" aria-hidden />
                  <span>{unknown}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="rounded-sm border border-border bg-panel p-3">
          <SectionTitle title="Evidence for the root" />
          <div className="mt-2 flex flex-wrap gap-1">
            {root?.evidence.length ? (
              root.evidence.map((ref, index) => (
                <button
                  key={`${ref.sourceId}-${index}`}
                  type="button"
                  onClick={() => onOpenEvidence(ref)}
                  className="chip border-border-strong text-muted hover:border-accent hover:text-accent"
                >
                  {sources.find((source) => source.id === ref.sourceId)?.relativePath.split("/").pop() ??
                    ref.sourceId}
                  <span className="mono text-faint">L{ref.startLine}–{ref.endLine}</span>
                </button>
              ))
            ) : (
              <span className="text-2xs text-faint">
                No direct source evidence for the selected root.
              </span>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

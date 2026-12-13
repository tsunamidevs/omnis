"use client";

import { useState } from "react";
import { formatClock, formatDate, formatTokens } from "../lib/format";
import type {
  AnalysisMode,
  InfraNode,
  SourceDocument,
  SourceRef,
  WorkspaceBundle,
} from "../lib/types";
import {
  EvidenceChip,
  MockTag,
  SectionTitle,
  StatusBadge,
} from "./badges";

function NodeChip({
  node,
  active,
  onClick,
}: {
  node: InfraNode | undefined;
  active: boolean;
  onClick: () => void;
}) {
  if (!node) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      title={`${node.kind} · ${String(node.attributes.siteName ?? "unassigned")}`}
      className={`chip transition-colors ${
        active
          ? "border-accent/60 bg-accent/10 text-accent"
          : "border-border-strong text-muted hover:border-accent hover:text-accent"
      }`}
    >
      {node.label}
    </button>
  );
}

export function RightPanel({
  bundle,
  mode,
  question,
  onQuestionChange,
  onAsk,
  askNote,
  selectedNodeId,
  onSelectNode,
  onOpenEvidence,
}: {
  bundle: WorkspaceBundle;
  mode: AnalysisMode;
  question: string;
  onQuestionChange: (question: string) => void;
  onAsk: () => void;
  askNote: string | null;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onOpenEvidence: (ref: SourceRef) => void;
}) {
  const [tab, setTab] = useState<"findings" | "timeline">("findings");
  const { analysis, timeline, dependencyPaths, sources } = bundle;
  const nodeById = new Map(analysis.nodes.map((node) => [node.id, node]));
  const edgeById = new Map(analysis.edges.map((edge) => [edge.id, edge]));

  const findingCounts = {
    observed: analysis.findings.filter((f) => f.status === "observed").length,
    inferred: analysis.findings.filter((f) => f.status === "inferred").length,
    unknown: analysis.findings.filter((f) => f.status === "unknown").length,
  };

  return (
    <aside className="flex w-[372px] shrink-0 flex-col border-l border-border bg-panel">
      <div className="flex items-center border-b border-border" role="tablist" aria-label="Analysis panel">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "findings"}
          onClick={() => setTab("findings")}
          className={`flex-1 border-b-2 px-3 py-2 text-2xs font-semibold uppercase tracking-[0.08em] ${
            tab === "findings"
              ? "border-accent text-fg"
              : "border-transparent text-muted hover:text-fg"
          }`}
        >
          Findings <span className="mono font-normal text-faint">{analysis.findings.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "timeline"}
          onClick={() => setTab("timeline")}
          className={`flex-1 border-b-2 px-3 py-2 text-2xs font-semibold uppercase tracking-[0.08em] ${
            tab === "timeline"
              ? "border-accent text-fg"
              : "border-transparent text-muted hover:text-fg"
          }`}
        >
          Timeline <span className="mono font-normal text-faint">{timeline.length}</span>
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto scroll-thin">
        {tab === "findings" ? (
          <div className="divide-y divide-border">
            <section className="space-y-2 p-3">
              <div className="flex items-center gap-1.5">
                <span className="label">Question</span>
                {mode === "recorded" ? (
                  <MockTag
                    label="RECORDED"
                    title="The answer is a saved model response replayed for this exact question and corpus."
                  />
                ) : (
                  <MockTag />
                )}
                <span className="chip border-border-strong text-faint">{mode} mode</span>
              </div>
              <textarea
                value={question}
                onChange={(event) => onQuestionChange(event.target.value)}
                rows={3}
                aria-label="Question about the infrastructure"
                className="w-full resize-none rounded-sm border border-border bg-panel-2 px-2 py-1.5 text-xs leading-relaxed text-fg focus:border-accent focus:outline-none"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onAsk}
                  className="rounded-sm border border-accent/50 bg-accent/10 px-2.5 py-1 text-2xs font-medium text-accent hover:bg-accent/20"
                >
                  Ask
                </button>
                <span className="text-2xs text-faint">
                  {mode === "live"
                    ? "Live mode is off."
                    : mode === "recorded"
                      ? "Replays the bundled saved response; no model call."
                      : "Runs locally from a fixture."}
                </span>
              </div>
              {askNote && (
                <p className="rounded-sm border border-border bg-panel-2 px-2 py-1.5 text-2xs leading-relaxed text-muted">
                  {askNote}
                </p>
              )}
              <div className="rounded-sm border border-border bg-panel-2/60 p-2">
                <div className="flex items-center gap-1.5">
                  <span className="label">Conclusion</span>
                  <MockTag label={mode === "recorded" ? "RECORDED RESULT" : "MOCK RESULT"} />
                </div>
                <p className="mt-1 text-xs leading-relaxed text-fg">{analysis.summary}</p>
                <div className="mono mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-faint">
                  <span>schema {analysis.schemaVersion}</span>
                  <span>·</span>
                  <span>{analysis.snapshotIds.join(", ")}</span>
                  <span>·</span>
                  <span>{formatTokens(bundle.contextUsage.estimatedTokens)} est. tokens</span>
                </div>
              </div>
            </section>

            <section className="space-y-2 p-3">
              <SectionTitle
                title="Findings"
                count={analysis.findings.length}
                action={
                  <div className="flex items-center gap-1">
                    <span className="chip border-observed/40 text-observed">{findingCounts.observed}</span>
                    <span className="chip border-inferred/40 text-inferred">{findingCounts.inferred}</span>
                    <span className="chip border-unknown/40 text-unknown">{findingCounts.unknown}</span>
                  </div>
                }
              />
              <ol className="space-y-1.5">
                {analysis.findings.map((finding, index) => {
                  const touchesSelected =
                    selectedNodeId !== null &&
                    finding.affectedNodeIds.includes(selectedNodeId);
                  return (
                    <li
                      key={finding.id}
                      className={`rounded-sm border p-2 ${
                        touchesSelected
                          ? "border-accent/50 bg-accent/5"
                          : "border-border bg-panel-2/40"
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="mono text-2xs text-faint">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <StatusBadge status={finding.status} />
                        <span className="mono ml-auto text-[10px] text-faint">{finding.id}</span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-fg">{finding.statement}</p>
                      {finding.uncertainty && (
                        <p className="mt-1 border-l border-inferred/50 pl-1.5 text-2xs leading-relaxed text-muted">
                          {finding.uncertainty}
                        </p>
                      )}
                      {finding.affectedNodeIds.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1">
                          <span className="text-[9px] uppercase tracking-wide text-faint">systems</span>
                          {finding.affectedNodeIds.map((nodeId) => (
                            <NodeChip
                              key={nodeId}
                              node={nodeById.get(nodeId)}
                              active={selectedNodeId === nodeId}
                              onClick={() => onSelectNode(nodeId)}
                            />
                          ))}
                        </div>
                      )}
                      {finding.evidence.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {finding.evidence.map((ref, refIndex) => (
                            <EvidenceChip
                              key={`${ref.sourceId}-${ref.startLine}-${refIndex}`}
                              sourceRef={ref}
                              sources={sources}
                              onClick={() => onOpenEvidence(ref)}
                            />
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>

            <section className="space-y-1.5 p-3">
              <SectionTitle title="Dependency paths" count={dependencyPaths.length} />
              <ul className="space-y-1">
                {dependencyPaths.map((path) => {
                  const statuses = path.edgeIds
                    .map((edgeId) => edgeById.get(edgeId)?.status)
                    .filter(Boolean);
                  return (
                    <li key={path.id}>
                      <button
                        type="button"
                        onClick={() => {
                          const last = path.nodeIds[path.nodeIds.length - 1];
                          if (last) onSelectNode(last);
                        }}
                        className="w-full rounded-sm border border-border bg-panel-2/40 px-2 py-1 text-left hover:border-border-strong"
                        title="Select the final node on the graph"
                      >
                        <div className="mono flex items-center gap-1 text-[10px] leading-4 text-muted">
                          {path.nodeIds.map((nodeId, index) => (
                            <span key={`${path.id}-${nodeId}-${index}`} className="flex min-w-0 items-center gap-1">
                              {index > 0 && <span className="text-faint">→</span>}
                              <span className="truncate text-fg">
                                {nodeById.get(nodeId)?.label ?? nodeId}
                              </span>
                            </span>
                          ))}
                        </div>
                        <div className="mt-1 flex items-center gap-1">
                          {statuses.map((status, index) => (
                            <span
                              key={`${path.id}-status-${index}`}
                              className={`h-1 flex-1 rounded-full ${
                                status === "conflicting"
                                  ? "bg-conflicting"
                                  : status === "inferred"
                                    ? "bg-inferred"
                                    : "bg-observed"
                              }`}
                              title={status}
                            />
                          ))}
                          {path.note && (
                            <span className="ml-1 truncate text-[9px] text-faint" title={path.note}>
                              {path.note}
                            </span>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="space-y-1.5 p-3">
              <SectionTitle title="Alternative explanations" count={analysis.alternatives.length} />
              <ul className="space-y-1">
                {analysis.alternatives.map((alternative, index) => (
                  <li key={index} className="flex gap-1.5 text-2xs leading-relaxed text-muted">
                    <span className="mono shrink-0 text-faint">alt{index + 1}</span>
                    <span>{alternative}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="space-y-1.5 p-3 pb-5">
              <SectionTitle title="Missing evidence" count={analysis.missingEvidence.length} />
              <ul className="space-y-1">
                {analysis.missingEvidence.map((item, index) => (
                  <li key={index} className="flex gap-1.5 text-2xs leading-relaxed text-muted">
                    <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-conflicting" aria-hidden />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ) : (
          <div className="p-3">
            <div className="flex items-center gap-1.5">
              <span className="label">Incident timeline</span>
              <MockTag label="FIXTURE EVENTS" />
            </div>
            <p className="mt-1 text-2xs text-faint">
              Times are UTC. Observed events come from source evidence; inferred
              events are marked.
            </p>
            <ol className="mt-3 space-y-0">
              {timeline.map((event, index) => (
                <li key={event.id} className="relative flex gap-2 pb-3">
                  <div className="flex w-4 flex-col items-center">
                    <span
                      className={`mt-1 h-2 w-2 shrink-0 rounded-full border ${
                        event.status === "observed"
                          ? "border-observed bg-observed/60"
                          : event.status === "inferred"
                            ? "border-inferred bg-inferred/40"
                            : "border-unknown bg-transparent"
                      }`}
                      aria-hidden
                    />
                    {index < timeline.length - 1 && (
                      <span className="mt-0.5 w-px flex-1 bg-border" aria-hidden />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="mono text-2xs text-muted">{formatClock(event.at)}</span>
                      <StatusBadge status={event.status} />
                    </div>
                    <div className="mt-0.5 text-xs font-medium text-fg">{event.title}</div>
                    {event.detail && (
                      <p className="mt-0.5 text-2xs leading-relaxed text-muted">{event.detail}</p>
                    )}
                    <div className="mt-1 flex flex-wrap gap-1">
                      {event.nodeIds.map((nodeId) => (
                        <NodeChip
                          key={`${event.id}-${nodeId}`}
                          node={nodeById.get(nodeId)}
                          active={selectedNodeId === nodeId}
                          onClick={() => onSelectNode(nodeId)}
                        />
                      ))}
                      {event.evidence.map((ref, refIndex) => (
                        <EvidenceChip
                          key={`${event.id}-${ref.sourceId}-${refIndex}`}
                          sourceRef={ref}
                          sources={sources}
                          onClick={() => onOpenEvidence(ref)}
                        />
                      ))}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
            <div className="mono mt-2 flex items-center gap-2 border-t border-border pt-2 text-[10px] text-faint">
              <span>window 01:30–03:00 UTC</span>
              <span>·</span>
              <span>{formatDate("2026-12-11T00:00:00Z")}</span>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

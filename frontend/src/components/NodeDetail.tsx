import type {
  AnalysisResult,
  InfraNode,
  SelectedEdgeInfo,
  SourceDocument,
  SourceRef,
} from "../lib/types";
import { EvidenceChip, MockTag, SectionTitle, StatusBadge } from "./badges";

function AttributeTable({ attributes }: { attributes: Record<string, unknown> }) {
  const entries = Object.entries(attributes).filter(([key]) => key !== "siteName");
  if (entries.length === 0) {
    return <p className="text-2xs text-faint">No structured attributes.</p>;
  }
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
      {entries.map(([key, value]) => (
        <div key={key} className="contents">
          <dt className="text-2xs text-faint">{key}</dt>
          <dd className="mono truncate text-2xs text-fg" title={String(value)}>
            {typeof value === "string" ? value : JSON.stringify(value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function NodeDetail({
  node,
  edge,
  analysis,
  sources,
  onOpenEvidence,
  onSelectNode,
  onWhatIf,
  onClose,
  realGraph = false,
}: {
  node: InfraNode | null;
  edge: SelectedEdgeInfo | null;
  analysis: AnalysisResult;
  sources: SourceDocument[];
  onOpenEvidence: (ref: SourceRef) => void;
  onSelectNode: (nodeId: string) => void;
  onWhatIf: (nodeId: string) => void;
  onClose: () => void;
  realGraph?: boolean;
}) {
  const nodeById = new Map(analysis.nodes.map((item) => [item.id, item]));

  return (
    <section className="flex max-h-[236px] shrink-0 flex-col overflow-hidden border-t border-border bg-panel">
      <header className="flex items-center gap-2 border-b border-border px-3 py-1.5">
        <span className="label">{edge ? "Selected link" : "Selected node"}</span>
        {edge ? (
          <span className="mono truncate text-xs text-fg">{edge.id}</span>
        ) : node ? (
          <span className="truncate text-xs font-medium text-fg">{node.label}</span>
        ) : null}
        {node && <span className="chip border-border-strong text-faint">{node.kind}</span>}
        <div className="ml-auto flex items-center gap-1.5">
          {node && (
            <>
              <button
                type="button"
                onClick={() => onWhatIf(node.id)}
                className="rounded-sm border border-border px-2 py-0.5 text-2xs text-muted hover:border-accent hover:text-accent"
              >
                What-if from here
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close detail"
            className="flex h-5 w-5 items-center justify-center rounded-sm border border-border text-faint hover:text-fg"
          >
            ×
          </button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-3 scroll-thin lg:grid-cols-[1.2fr_1fr_1fr]">
        {edge ? (
          <>
            <div className="space-y-2">
              <SectionTitle title="Link" count={edge.edgeIds.length} />
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge status={edge.status} />
                {edge.kinds.map((kind) => (
                  <span key={kind} className="chip border-border-strong text-faint">
                    {kind}
                  </span>
                ))}
                {edge.count > 1 && (
                  <span className="chip border-border-strong text-faint">
                    {edge.count} aggregated
                  </span>
                )}
              </div>
              <p className="text-2xs leading-relaxed text-muted">
                Edges point from the dependent system to its prerequisite. Impact
                analysis traverses them in the opposite direction.
              </p>
            </div>
            <div className="min-w-0 space-y-1.5">
              <SectionTitle title="Underlying edges" />
              {edge.edgeIds.map((edgeId) => {
                const original = analysis.edges.find((item) => item.id === edgeId);
                if (!original) {
                  return (
                    <p key={edgeId} className="mono text-2xs text-faint">
                      {edgeId} (not in graph)
                    </p>
                  );
                }
                const from = nodeById.get(original.from)?.label ?? original.from;
                const to = nodeById.get(original.to)?.label ?? original.to;
                return (
                  <div key={edgeId} className="rounded-sm border border-border bg-panel-2/50 px-2 py-1">
                    <div className="flex items-center gap-1.5 text-2xs">
                      <span className="truncate text-fg">{from}</span>
                      <span className="text-faint">→</span>
                      <span className="truncate text-fg">{to}</span>
                      <span className="ml-auto shrink-0">
                        <StatusBadge status={original.status} />
                      </span>
                    </div>
                    {original.notes && (
                      <p className="mt-1 text-2xs text-muted">{original.notes}</p>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="min-w-0 space-y-1.5">
              <SectionTitle title="Evidence" />
              <div className="flex flex-wrap gap-1">
                {[...new Set(edge.edgeIds)]
                  .flatMap(
                    (edgeId) =>
                      analysis.edges.find((item) => item.id === edgeId)?.evidence ?? [],
                  )
                  .map((ref, index) => (
                    <EvidenceChip
                      key={`${ref.sourceId}-${ref.startLine}-${index}`}
                      sourceRef={ref}
                      sources={sources}
                      onClick={() => onOpenEvidence(ref)}
                    />
                  ))}
              </div>
            </div>
          </>
        ) : node ? (
          <>
            <div className="min-w-0 space-y-2">
              <SectionTitle title="Attributes" />
              <AttributeTable attributes={node.attributes} />
              <div className="flex flex-wrap gap-1">
                {node.evidence.map((ref, index) => (
                  <EvidenceChip
                    key={`${ref.sourceId}-${ref.startLine}-${index}`}
                    sourceRef={ref}
                    sources={sources}
                    onClick={() => onOpenEvidence(ref)}
                  />
                ))}
                {node.evidence.length === 0 && (
                  <span className="text-2xs text-faint">
                    No direct source evidence for this node.
                  </span>
                )}
              </div>
            </div>
            <div className="min-w-0 space-y-1.5">
              <SectionTitle title="Connections" count={
                analysis.edges.filter((item) => item.from === node.id || item.to === node.id).length
              } />
              <ul className="space-y-0.5">
                {analysis.edges
                  .filter((item) => item.from === node.id || item.to === node.id)
                  .map((item) => {
                    const outgoing = item.from === node.id;
                    const otherId = outgoing ? item.to : item.from;
                    const other = nodeById.get(otherId);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => onSelectNode(otherId)}
                          className="flex w-full items-center gap-1.5 rounded-sm px-1 py-0.5 text-left text-2xs hover:bg-panel-2"
                          title={`${item.kind} · ${other?.kind ?? "unknown"}`}
                        >
                          <span className="w-3 shrink-0 text-faint">{outgoing ? "→" : "←"}</span>
                          <span className="truncate text-fg">{other?.label ?? otherId}</span>
                          <span className="ml-auto shrink-0 text-faint">{item.kind}</span>
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                              item.status === "conflicting"
                                ? "bg-conflicting"
                                : item.status === "inferred"
                                  ? "bg-inferred"
                                  : "bg-observed"
                            }`}
                            aria-label={item.status}
                          />
                        </button>
                      </li>
                    );
                  })}
              </ul>
            </div>
            <div className="min-w-0 space-y-1.5">
              <SectionTitle title="Notes" />
              <p className="text-2xs leading-relaxed text-muted">
                Edges are typed and direction matters. A physical connection does
                not by itself prove that a service becomes unavailable.
              </p>
              <div className="flex flex-wrap gap-1">
                {realGraph ? (
                  <span className="chip border-border-strong text-faint">parsed from sources</span>
                ) : (
                  <MockTag label="FIXTURE GRAPH" />
                )}
                <span className="chip border-border-strong text-faint">
                  {node.attributes.siteName ? String(node.attributes.siteName) : "unassigned site"}
                </span>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}

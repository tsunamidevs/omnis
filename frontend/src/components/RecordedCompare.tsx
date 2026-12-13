"use client";

import { formatInt, formatLatency, formatPercent, formatTokens, shortHash, titleCase } from "../lib/format";
import { findCase, type RecordedBundle, type RecordedRun, type RecordedScores } from "../lib/recorded";
import type { SourceRef } from "../lib/types";
import { EvidenceChip, SectionTitle, StatusBadge } from "./badges";

const FACT_KEYS = ["change", "uplink", "storage", "verification", "failure"];

function score(scores: RecordedScores | null, key: string): unknown {
  return scores ? scores[key] : undefined;
}

function percent(value: unknown): string {
  return typeof value === "number" ? formatPercent(value) : "—";
}

function triState(value: unknown): { label: string; tone: string } {
  if (value === true) return { label: "yes", tone: "text-observed" };
  if (value === false) return { label: "no", tone: "text-conflicting" };
  if (value === null) return { label: "n/a", tone: "text-faint" };
  return { label: "unrun", tone: "text-faint" };
}

function Facts({ scores }: { scores: RecordedScores | null }) {
  const facts = (score(scores, "facts") ?? {}) as Record<string, boolean>;
  const supported = (score(scores, "evidenceByFact") ?? {}) as Record<string, boolean>;
  const keys = [...new Set([...FACT_KEYS, ...Object.keys(facts)])];
  if (keys.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {keys.map((key) => (
        <span
          key={key}
          title={facts[key] ? "Required fact found in the answer" : "Required fact not found"}
          className={`chip ${
            facts[key]
              ? supported[key]
                ? "border-observed/40 text-observed"
                : "border-inferred/40 text-inferred"
              : "border-border text-faint"
          }`}
        >
          {key}
          <span className="text-[9px] opacity-70">
            {facts[key] ? (supported[key] ? "cited" : "text") : "miss"}
          </span>
        </span>
      ))}
    </div>
  );
}

function Metric({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div className="rounded-sm border border-border bg-panel-2/40 px-2 py-1" title={title}>
      <div className="mono text-xs leading-4 text-fg">{value}</div>
      <div className="text-[9px] uppercase tracking-wide text-faint">{label}</div>
    </div>
  );
}

function RunCard({
  run,
  active,
  nodeLabels,
  sources,
  onSelect,
  onOpenEvidence,
}: {
  run: RecordedRun;
  active: boolean;
  nodeLabels: Map<string, string>;
  sources: RecordedBundle["manifest"]["sources"];
  onSelect: () => void;
  onOpenEvidence: (ref: SourceRef) => void;
}) {
  const usage = run.provenance.usage;
  const rootCause = triState(score(run.scores, "rootCauseCorrect"));
  const affected = [...new Set(run.result.findings.flatMap((finding) => finding.affectedNodeIds))];
  const citations = run.result.findings.flatMap((finding) => finding.evidence);

  return (
    <section
      className={`flex min-w-0 flex-col rounded-sm border bg-panel ${
        active ? "border-accent/60 shadow-[0_0_0_1px_var(--accent)]" : "border-border"
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border px-2.5 py-1.5 text-left hover:bg-panel-2/40"
      >
        <span className="text-xs font-semibold text-fg">{run.label}</span>
        <span className="chip border-dashed border-border-strong text-muted">RECORDED</span>
        <span className="mono text-[10px] text-faint">{run.strategy}</span>
        {active && <span className="ml-auto text-[10px] text-accent">shown on graph</span>}
      </button>

      <div className="grid grid-cols-3 gap-1.5 border-b border-border p-2">
        <Metric
          label="prompt tokens"
          value={usage?.prompt_tokens !== undefined ? formatInt(usage.prompt_tokens) : "not reported"}
          title="Provider-reported input tokens from the saved response"
        />
        <Metric
          label="completion"
          value={usage?.completion_tokens !== undefined ? formatInt(usage.completion_tokens) : "not reported"}
          title="Provider-reported output tokens from the saved response"
        />
        <Metric
          label="latency"
          value={formatLatency(run.provenance.elapsedMs ?? undefined)}
          title="Elapsed time recorded for the original request"
        />
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-1 border-b border-border px-2.5 py-2 text-2xs sm:grid-cols-3">
        <span className="flex items-center justify-between gap-1">
          <span className="text-faint">root cause</span>
          <span className={`mono ${rootCause.tone}`}>{rootCause.label}</span>
        </span>
        <span className="flex items-center justify-between gap-1">
          <span className="text-faint">facts</span>
          <span className="mono text-fg">{percent(score(run.scores, "requiredFactsRecovered"))}</span>
        </span>
        <span className="flex items-center justify-between gap-1">
          <span className="text-faint">affected P</span>
          <span className="mono text-fg">{percent(score(run.scores, "affectedServicePrecision"))}</span>
        </span>
        <span className="flex items-center justify-between gap-1">
          <span className="text-faint">affected R</span>
          <span className="mono text-fg">{percent(score(run.scores, "affectedServiceRecall"))}</span>
        </span>
        <span className="flex items-center justify-between gap-1">
          <span className="text-faint">citations</span>
          <span className="mono text-fg">{percent(score(run.scores, "citationValidity"))}</span>
        </span>
        <span className="flex items-center justify-between gap-1">
          <span className="text-faint">evidence</span>
          <span className="mono text-fg">{percent(score(run.scores, "expectedEvidenceCoverage"))}</span>
        </span>
      </div>

      <div className="px-2.5 py-2">
        <p className="text-xs leading-relaxed text-fg">{run.result.summary}</p>
        <Facts scores={run.scores} />

        <div className="mono mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[9px] text-faint">
          <span title={run.provenance.corpusHash ?? ""}>corpus {shortHash(run.provenance.corpusHash ?? "")}</span>
          <span title={run.provenance.promptHash ?? ""}>prompt {shortHash(run.provenance.promptHash ?? "")}</span>
          <span>{run.provenance.modelId ?? "unknown model"}</span>
          <span>mode {run.provenance.mode ?? "recorded"}</span>
        </div>

        {affected.length > 0 && (
          <div className="mt-2">
            <SectionTitle title="Affected systems" count={affected.length} />
            <div className="mt-1 flex flex-wrap gap-1">
              {affected.map((nodeId) => (
                <span key={nodeId} className="chip border-border-strong text-muted" title={nodeId}>
                  {nodeLabels.get(nodeId) ?? nodeId}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="mt-2">
          <SectionTitle title="Findings" count={run.result.findings.length} />
          <ol className="mt-1 space-y-1">
            {run.result.findings.map((finding) => (
              <li key={finding.id} className="rounded-sm border border-border bg-panel-2/40 p-1.5">
                <div className="flex items-center gap-1.5">
                  <StatusBadge status={finding.status} />
                  <span className="mono text-[9px] text-faint">{finding.id}</span>
                  {finding.affectedNodeIds.length > 0 && (
                    <span className="ml-auto text-[9px] text-faint">
                      {finding.affectedNodeIds.map((id) => nodeLabels.get(id) ?? id).join(", ")}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-2xs leading-relaxed text-fg">{finding.statement}</p>
                {finding.evidence.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {finding.evidence.map((ref, index) => (
                      <EvidenceChip
                        key={`${finding.id}-${ref.sourceId}-${ref.startLine}-${index}`}
                        sourceRef={ref}
                        sources={sources}
                        onClick={() => onOpenEvidence(ref)}
                      />
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </div>

        {citations.length > 0 && (
          <p className="mono mt-2 text-[9px] text-faint">
            {citations.length} citation{citations.length === 1 ? "" : "s"} · open any chip in the evidence drawer
          </p>
        )}
      </div>
    </section>
  );
}

export function RecordedCompare({
  bundle,
  caseId,
  strategy,
  onCaseChange,
  onStrategyChange,
  onOpenEvidence,
}: {
  bundle: RecordedBundle;
  caseId: string;
  strategy: string;
  onCaseChange: (caseId: string) => void;
  onStrategyChange: (strategy: string) => void;
  onOpenEvidence: (ref: SourceRef) => void;
}) {
  const item = findCase(bundle, caseId);
  const nodeLabels = new Map(bundle.graph.nodes.map((node) => [node.id, node.label]));

  return (
    <div className="min-h-0 flex-1 overflow-y-auto scroll-thin">
      <div className="border-b border-border bg-panel px-3 py-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-xs font-semibold text-fg">Recorded comparison</h2>
          <span className="chip border-dashed border-border-strong text-muted">RECORDED</span>
          <span className="text-2xs text-faint">
            Genuine saved responses replayed from the {bundle.dataset.tier ?? "1M"} Mereglass dataset. No model call is made.
          </span>
          <span className="ml-auto mono text-2xs text-faint" title={bundle.corpusHash}>
            corpus {shortHash(bundle.corpusHash)}
          </span>
        </div>

        <div role="group" aria-label="Recorded cases" className="mt-2 flex flex-wrap gap-1">
          {bundle.cases.map((candidate) => {
            const active = candidate.id === item.id;
            return (
              <button
                key={candidate.id}
                type="button"
                aria-pressed={active}
                onClick={() => onCaseChange(candidate.id)}
                className={`chip ${
                  active
                    ? "border-accent/60 bg-accent/10 text-accent"
                    : "border-border-strong text-muted hover:border-accent hover:text-accent"
                }`}
              >
                {candidate.name}
              </button>
            );
          })}
        </div>

        <p className="mt-2 max-w-[100ch] text-xs leading-relaxed text-fg">{item.question}</p>
        <div className="mono mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-faint">
          <span>snapshots {item.snapshotIds.join(", ")}</span>
          <span>·</span>
          <span>{bundle.manifest.sources.length} sources</span>
          <span>·</span>
          <span>~{formatTokens(bundle.manifest.estimatedTokens)} estimated tokens</span>
          <span>·</span>
          <span>{bundle.manifest.tokenizer}</span>
        </div>
      </div>

      <div className="grid gap-2 p-3 xl:grid-cols-2">
        {item.runs.map((run) => (
          <RunCard
            key={run.strategy}
            run={run}
            active={run.strategy === strategy}
            nodeLabels={nodeLabels}
            sources={bundle.manifest.sources}
            onSelect={() => onStrategyChange(run.strategy)}
            onOpenEvidence={onOpenEvidence}
          />
        ))}
      </div>

      <p className="px-3 pb-3 text-[10px] leading-relaxed text-faint">
        Scores are the saved evaluator results from the original reports. Provider token
        counts and latency come from the saved response; they are not estimates.
        Unrun combinations have no result and are never shown as zero.
        {item.runs.length > 0 && (
          <> Strategies: {item.runs.map((run) => titleCase(run.strategy)).join(" · ")}.</>
        )}
      </p>
    </div>
  );
}

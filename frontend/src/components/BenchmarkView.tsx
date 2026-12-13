"use client";

import { useState } from "react";
import {
  summarizeBenchmarkReports,
  type CaseSummaryCell,
} from "../lib/benchmarkSummary";
import type { BenchmarkCase, BenchmarkCell, BenchmarkMode, BenchmarkReport } from "../lib/types";
import { formatDate, formatInt, formatLatency, formatPercent, formatTokens } from "../lib/format";
import { MockTag, SectionTitle } from "./badges";

const MODE_BAR: Record<string, string> = {
  full_context: "bg-accent",
  retrieval_baseline: "bg-observed",
  limited_context: "bg-inferred",
  deterministic_graph: "bg-unknown",
};

function ModeDot({ modeId }: { modeId: string }) {
  return (
    <span
      className={`inline-block h-2 w-2 rounded-sm ${MODE_BAR[modeId] ?? "bg-muted"}`}
      aria-hidden
    />
  );
}

function AccuracyCell({ cell }: { cell: BenchmarkCell | undefined }) {
  if (!cell || cell.status === "unrun") {
    return (
      <span
        className="hatch inline-flex min-w-[3.2rem] items-center justify-center rounded-sm border border-border px-1 py-0.5 text-[10px] text-faint"
        title="No result was recorded. This is not zero."
      >
        unrun
      </span>
    );
  }
  return (
    <span className="mono text-2xs text-fg">{formatPercent(cell.accuracy)}</span>
  );
}

function SummaryCell({ cell }: { cell: CaseSummaryCell | undefined }) {
  if (!cell || cell.attempted === 0) {
    return (
      <span
        className="hatch inline-flex min-w-[3.2rem] items-center justify-center rounded-sm border border-border px-1 py-0.5 text-[10px] text-faint"
        title="No result was recorded. This is not zero."
      >
        unrun
      </span>
    );
  }
  return (
    <div className="space-y-0.5">
      <div className="mono text-2xs text-fg">
        {cell.completed}/{cell.attempted}
        {cell.errors > 0 && (
          <span className="text-conflicting">
            {" "}
            · {cell.errors} error{cell.errors === 1 ? "" : "s"}
          </span>
        )}
      </div>
      <div className="mono text-[10px] text-muted">
        {cell.evidenceCoverageMean !== null
          ? `evidence ${formatPercent(cell.evidenceCoverageMean)}`
          : "evidence —"}
      </div>
      {cell.rootCauseScored > 0 && (
        <div className="mono text-[10px] text-muted">
          root cause {cell.rootCauseCorrect}/{cell.rootCauseScored}
        </div>
      )}
    </div>
  );
}

function ModeRow({
  mode,
  cell,
}: {
  mode: BenchmarkMode;
  cell: BenchmarkCell | undefined;
}) {
  const unrun = !cell || cell.status === "unrun";
  return (
    <div className="flex items-center gap-2">
      <span className="flex w-[76px] shrink-0 items-center gap-1 text-2xs text-muted" title={mode.description}>
        <ModeDot modeId={mode.id} />
        <span className="truncate">{mode.shortLabel}</span>
      </span>
      <div className="relative h-3 min-w-0 flex-1 overflow-hidden rounded-sm border border-border bg-panel-2">
        {unrun ? (
          <div className="hatch h-full w-full" />
        ) : (
          <div
            className={`h-full ${MODE_BAR[mode.id] ?? "bg-muted"}`}
            style={{ width: `${Math.max(2, (cell.accuracy ?? 0) * 100)}%` }}
          />
        )}
      </div>
      <span className="mono w-12 shrink-0 text-right text-2xs text-muted">
        {unrun ? "unrun" : formatPercent(cell.accuracy)}
      </span>
    </div>
  );
}

function CaseCard({ benchmarkCase, modes }: { benchmarkCase: BenchmarkCase; modes: BenchmarkMode[] }) {
  return (
    <div className="rounded-sm border border-border bg-panel p-2.5">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-xs font-medium text-fg">{benchmarkCase.name}</span>
        <span className="mono text-[10px] text-faint">
          {formatTokens(benchmarkCase.corpusTokens)} corpus tokens
        </span>
        <span className="ml-auto mono text-[10px] text-faint">{benchmarkCase.id}</span>
      </div>
      <p className="mt-0.5 truncate text-2xs text-muted" title={benchmarkCase.question}>
        {benchmarkCase.question}
      </p>
      <div className="mt-2 space-y-1">
        {modes.map((mode) => (
          <ModeRow key={mode.id} mode={mode} cell={benchmarkCase.modes[mode.id]} />
        ))}
      </div>
      {benchmarkCase.note && (
        <p className="mt-1.5 text-[10px] text-faint">{benchmarkCase.note}</p>
      )}
    </div>
  );
}

export function BenchmarkView({
  report,
  reports,
}: {
  report: BenchmarkReport;
  reports?: BenchmarkReport[];
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const all = reports && reports.length > 0 ? reports : [report];
  const active = all.find((candidate) => candidate.reportId === selectedId) ?? all[0];
  const runCount = active.cases.reduce(
    (sum, benchmarkCase) =>
      sum +
      active.modes.filter((mode) => benchmarkCase.modes[mode.id]?.status === "run").length,
    0,
  );
  const totalCount = active.cases.length * active.modes.length;
  const summary =
    reports && reports.length > 1 ? summarizeBenchmarkReports(all) : null;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto scroll-thin">
      <div className="border-b border-border bg-panel px-3 py-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-xs font-semibold text-fg">Benchmark</h2>
          {active.origin === "fixture" ? (
            <MockTag label="MOCK RESULTS" title="Illustrative fixture values. No measurement is claimed." />
          ) : (
            <span
              className="chip border-inferred/40 bg-inferred/10 text-inferred"
              title="Scores read from saved benchmark reports of genuine model runs."
            >
              RECORDED RESULTS
            </span>
          )}
          <span className="chip border-border-strong text-faint">{active.modelId}</span>
          <span className="mono text-2xs text-faint">{formatDate(active.createdAt)}</span>
          <span className="ml-auto mono text-2xs text-muted">
            {runCount}/{totalCount} cells run
          </span>
        </div>
        <p className="mt-1 max-w-[90ch] text-2xs leading-relaxed text-muted">{active.note}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          {active.modes.map((mode) => (
            <span key={mode.id} className="flex items-center gap-1 text-2xs text-muted" title={mode.description}>
              <ModeDot modeId={mode.id} />
              {mode.label}
            </span>
          ))}
        </div>
      </div>

      <div className="space-y-3 p-3">
        {summary && (
          <section className="overflow-x-auto rounded-sm border border-border bg-panel">
            <div className="border-b border-border px-3 py-2">
              <SectionTitle title="Across all estates" count={summary.rows.length} />
              <p className="mt-0.5 text-[10px] text-faint">
                Every loaded report, grouped by case and strategy. A hatched cell was
                never run and is not zero.
              </p>
            </div>
            <table className="w-full min-w-[620px] border-collapse text-left">
              <thead>
                <tr className="border-b border-border text-2xs uppercase tracking-wide text-faint">
                  <th className="px-3 py-1.5 font-medium">Case</th>
                  {summary.strategies.map((strategy) => (
                    <th key={strategy.id} className="px-2 py-1.5 text-right font-medium">
                      <span className="inline-flex items-center gap-1">
                        <ModeDot modeId={strategy.id} />
                        {strategy.shortLabel}
                      </span>
                      <span className="mt-0.5 block font-normal normal-case tracking-normal text-[9px] text-faint">
                        median{" "}
                        {strategy.medianPromptTokens !== null
                          ? formatTokens(strategy.medianPromptTokens)
                          : "—"}{" "}
                        input
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {summary.rows.map((row) => (
                  <tr
                    key={row.caseId}
                    className="border-b border-border last:border-b-0 hover:bg-panel-2/40"
                  >
                    <td className="px-3 py-1.5">
                      <div className="text-2xs text-fg">{row.caseName}</div>
                      <div className="mono text-[9px] text-faint">{row.caseId}</div>
                    </td>
                    {summary.strategies.map((strategy) => (
                      <td key={strategy.id} className="px-2 py-1.5 text-right align-top">
                        <SummaryCell cell={row.cells[strategy.id]} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-border px-3 py-2 text-[10px] leading-relaxed text-faint">
              Automatic scorer. Text-pattern checks miss some correct wordings; see
              benchmarks/results/RESULTS.md for the hand-checked counts.
            </p>
          </section>
        )}

        {all.length > 1 && (
          <section>
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <SectionTitle title="Single report" />
              <span className="text-[10px] text-faint">{active.reportId}</span>
            </div>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Benchmark reports">
              {all.map((candidate) => (
                <button
                  key={candidate.reportId}
                  type="button"
                  aria-pressed={candidate.reportId === active.reportId}
                  onClick={() => setSelectedId(candidate.reportId)}
                  className={`chip ${
                    candidate.reportId === active.reportId
                      ? "border-accent/60 bg-accent/10 text-accent"
                      : "border-border-strong text-muted hover:border-accent hover:text-accent"
                  }`}
                >
                  {candidate.reportId}
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="overflow-x-auto rounded-sm border border-border bg-panel">
          <div className="border-b border-border px-3 py-2">
            <SectionTitle title="Paired results · accuracy" />
            <p className="mt-0.5 text-[10px] text-faint">
              The same case set is used for every mode. An unrun cell has no result
              and is never shown as zero.
            </p>
          </div>
          <table className="w-full min-w-[620px] border-collapse text-left">
            <thead>
              <tr className="border-b border-border text-2xs uppercase tracking-wide text-faint">
                <th className="px-3 py-1.5 font-medium">Case</th>
                <th className="px-2 py-1.5 text-right font-medium">Corpus</th>
                {active.modes.map((mode) => (
                  <th key={mode.id} className="px-2 py-1.5 text-right font-medium">
                    <span className="inline-flex items-center gap-1">
                      <ModeDot modeId={mode.id} />
                      {mode.shortLabel}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {active.cases.map((benchmarkCase) => (
                <tr key={benchmarkCase.id} className="border-b border-border last:border-b-0 hover:bg-panel-2/40">
                  <td className="px-3 py-1.5">
                    <div className="text-2xs text-fg">{benchmarkCase.name}</div>
                    <div className="mono text-[9px] text-faint">{benchmarkCase.id}</div>
                  </td>
                  <td className="mono px-2 py-1.5 text-right text-2xs text-muted">
                    {formatTokens(benchmarkCase.corpusTokens)}
                  </td>
                  {active.modes.map((mode) => (
                    <td key={mode.id} className="px-2 py-1.5 text-right">
                      <AccuracyCell cell={benchmarkCase.modes[mode.id]} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section>
          <div className="mb-1.5 flex items-center gap-2">
            <SectionTitle title="Accuracy by case" count={active.cases.length} />
            <span className="text-[10px] text-faint">hatched = unrun</span>
          </div>
          <div className="grid gap-2 lg:grid-cols-2 xl:grid-cols-3">
            {active.cases.map((benchmarkCase) => (
              <CaseCard key={benchmarkCase.id} benchmarkCase={benchmarkCase} modes={active.modes} />
            ))}
          </div>
        </section>

        <details className="rounded-sm border border-border bg-panel">
          <summary className="cursor-pointer select-none px-3 py-2 text-2xs font-semibold uppercase tracking-[0.08em] text-muted hover:text-fg">
            All metrics
          </summary>
          <div className="overflow-x-auto border-t border-border">
            <table className="w-full min-w-[760px] border-collapse text-left">
              <thead>
                <tr className="border-b border-border text-2xs uppercase tracking-wide text-faint">
                  <th className="px-3 py-1.5 font-medium">Case</th>
                  <th className="px-2 py-1.5 font-medium">Mode</th>
                  <th className="px-2 py-1.5 text-right font-medium">Acc.</th>
                  <th className="px-2 py-1.5 text-right font-medium">Citations</th>
                  <th className="px-2 py-1.5 text-right font-medium">Latency</th>
                  <th className="px-2 py-1.5 text-right font-medium">Input</th>
                  <th className="px-2 py-1.5 text-right font-medium">Output</th>
                  <th className="px-2 py-1.5 font-medium">Note</th>
                </tr>
              </thead>
              <tbody>
                {active.cases.flatMap((benchmarkCase) =>
                  active.modes.map((mode) => {
                    const cell = benchmarkCase.modes[mode.id];
                    const unrun = !cell || cell.status === "unrun";
                    return (
                      <tr key={`${benchmarkCase.id}-${mode.id}`} className="border-b border-border last:border-b-0">
                        <td className="px-3 py-1 text-2xs text-fg">{benchmarkCase.name}</td>
                        <td className="px-2 py-1 text-2xs text-muted">
                          <span className="inline-flex items-center gap-1">
                            <ModeDot modeId={mode.id} />
                            {mode.shortLabel}
                          </span>
                        </td>
                        {unrun ? (
                          <td colSpan={5} className="px-2 py-1">
                            <span className="hatch inline-flex rounded-sm border border-border px-2 py-0.5 text-[10px] text-faint">
                              unrun
                            </span>
                          </td>
                        ) : (
                          <>
                            <td className="mono px-2 py-1 text-right text-2xs">{formatPercent(cell.accuracy)}</td>
                            <td className="mono px-2 py-1 text-right text-2xs">{formatPercent(cell.citationValidity)}</td>
                            <td className="mono px-2 py-1 text-right text-2xs">{formatLatency(cell.latencyMs)}</td>
                            <td className="mono px-2 py-1 text-right text-2xs">{formatInt(cell.inputTokens ?? 0)}</td>
                            <td className="mono px-2 py-1 text-right text-2xs">{formatInt(cell.outputTokens ?? 0)}</td>
                          </>
                        )}
                        <td className="max-w-[220px] truncate px-2 py-1 text-[10px] text-faint" title={cell?.note}>
                          {cell?.note ?? ""}
                        </td>
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </div>
        </details>

        <p className="pb-2 text-[10px] leading-relaxed text-faint">
          {active.origin === "fixture"
            ? "Percentages, corpus sizes, latencies and token counts in this view are illustrative fixture values. A genuine full-context run is required before claiming any measured result."
            : "Scores come from the saved evaluator reports of genuine model runs. Accuracy is the fraction of required facts recovered. Unrun cells have no result and are never shown as zero."}
        </p>
      </div>
    </div>
  );
}

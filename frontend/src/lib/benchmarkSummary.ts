/**
 * Aggregates the loaded benchmark reports into one summary per case and
 * strategy. Every number is derived from cells that were actually run: a
 * strategy with no run is left out, never counted as zero.
 */

import type { BenchmarkReport } from "./types";

/** Canonical display order for the strategies that appear in saved reports. */
const STRATEGY_ORDER = [
  "full_context",
  "retrieval_baseline",
  "limited_context",
  "deterministic_graph",
];

export interface CaseSummaryCell {
  /** Runs that were attempted, including those that failed. */
  attempted: number;
  /** Runs that completed and produced scores. */
  completed: number;
  /** Attempted runs that ended in an error. */
  errors: number;
  /** Mean expected-evidence coverage over completed runs, 0..1. */
  evidenceCoverageMean: number | null;
  /** Completed runs whose root-cause verdict was true. */
  rootCauseCorrect: number;
  /** Completed runs that have a non-null root-cause verdict. */
  rootCauseScored: number;
}

export interface CaseSummaryRow {
  caseId: string;
  caseName: string;
  cells: Record<string, CaseSummaryCell>;
}

export interface StrategySummary {
  id: string;
  label: string;
  shortLabel: string;
  /** Median prompt tokens over every completed run of this strategy. */
  medianPromptTokens: number | null;
}

export interface BenchmarkSummary {
  strategies: StrategySummary[];
  rows: CaseSummaryRow[];
}

interface MutableCell {
  attempted: number;
  completed: number;
  errors: number;
  evidenceCoverageSum: number;
  evidenceCoverageCount: number;
  rootCauseCorrect: number;
  rootCauseScored: number;
}

function emptyCell(): MutableCell {
  return {
    attempted: 0,
    completed: 0,
    errors: 0,
    evidenceCoverageSum: 0,
    evidenceCoverageCount: 0,
    rootCauseCorrect: 0,
    rootCauseScored: 0,
  };
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

export function summarizeBenchmarkReports(reports: BenchmarkReport[]): BenchmarkSummary {
  const modeLabels = new Map<string, { label: string; shortLabel: string }>();
  const rowsById = new Map<string, { caseId: string; caseName: string; cells: Record<string, MutableCell> }>();
  const promptTokensByStrategy = new Map<string, number[]>();

  for (const report of reports) {
    for (const mode of report.modes) {
      modeLabels.set(mode.id, { label: mode.label, shortLabel: mode.shortLabel });
    }
    for (const benchmarkCase of report.cases) {
      let row = rowsById.get(benchmarkCase.id);
      if (!row) {
        row = { caseId: benchmarkCase.id, caseName: benchmarkCase.name, cells: {} };
        rowsById.set(benchmarkCase.id, row);
      }
      for (const [modeId, cell] of Object.entries(benchmarkCase.modes)) {
        const summary = row.cells[modeId] ?? emptyCell();
        row.cells[modeId] = summary;
        if (cell.status === "run") {
          summary.attempted += 1;
          summary.completed += 1;
          if (typeof cell.evidenceCoverage === "number") {
            summary.evidenceCoverageSum += cell.evidenceCoverage;
            summary.evidenceCoverageCount += 1;
          }
          if (cell.rootCauseCorrect === true) {
            summary.rootCauseCorrect += 1;
            summary.rootCauseScored += 1;
          } else if (cell.rootCauseCorrect === false) {
            summary.rootCauseScored += 1;
          }
          if (typeof cell.inputTokens === "number") {
            const tokens = promptTokensByStrategy.get(modeId) ?? [];
            tokens.push(cell.inputTokens);
            promptTokensByStrategy.set(modeId, tokens);
          }
        } else if (cell.errored) {
          summary.attempted += 1;
          summary.errors += 1;
        }
      }
    }
  }

  const presentStrategies = STRATEGY_ORDER.filter(
    (id) =>
      Array.from(rowsById.values()).some((row) => (row.cells[id]?.attempted ?? 0) > 0),
  );

  const strategies: StrategySummary[] = presentStrategies.map((id) => {
    const labels = modeLabels.get(id);
    return {
      id,
      label: labels?.label ?? id,
      shortLabel: labels?.shortLabel ?? id,
      medianPromptTokens: median(promptTokensByStrategy.get(id) ?? []),
    };
  });

  const rows: CaseSummaryRow[] = Array.from(rowsById.values()).map((row) => {
    const cells: Record<string, CaseSummaryCell> = {};
    for (const [modeId, summary] of Object.entries(row.cells)) {
      cells[modeId] = {
        attempted: summary.attempted,
        completed: summary.completed,
        errors: summary.errors,
        evidenceCoverageMean:
          summary.evidenceCoverageCount > 0
            ? summary.evidenceCoverageSum / summary.evidenceCoverageCount
            : null,
        rootCauseCorrect: summary.rootCauseCorrect,
        rootCauseScored: summary.rootCauseScored,
      };
    }
    return { caseId: row.caseId, caseName: row.caseName, cells };
  });

  return { strategies, rows };
}

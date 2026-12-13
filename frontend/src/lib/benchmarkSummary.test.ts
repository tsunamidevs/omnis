import { describe, expect, it } from "vitest";
import { median, summarizeBenchmarkReports } from "./benchmarkSummary";
import type { BenchmarkMode, BenchmarkReport } from "./types";

const MODES: BenchmarkMode[] = [
  { id: "full_context", label: "Full context", shortLabel: "Full", description: "" },
  { id: "retrieval_baseline", label: "Retrieval baseline", shortLabel: "Retrieval", description: "" },
  { id: "limited_context", label: "Limited context", shortLabel: "Limited", description: "" },
];

function makeReport(
  reportId: string,
  modes: BenchmarkReport["cases"][number]["modes"],
): BenchmarkReport {
  return {
    reportId,
    createdAt: "",
    modelId: "test-model",
    origin: "backend",
    modes: MODES,
    cases: [
      {
        id: "interruption",
        name: "Cross-system service interruption",
        question: "",
        corpusTokens: 0,
        modes,
      },
    ],
    note: "",
  };
}

describe("benchmark summary", () => {
  it("computes a median without treating an empty list as zero", () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });

  it("aggregates runs, errors and an unrun strategy without counting them as zero", () => {
    const reports = [
      makeReport("a", {
        full_context: {
          status: "run",
          evidenceCoverage: 0.5,
          rootCauseCorrect: true,
          inputTokens: 100,
        },
        // Attempted and failed: counts as an attempt, not as a completed run.
        retrieval_baseline: { status: "unrun", errored: true },
        // Never run: must stay out of the strategy list.
        limited_context: { status: "unrun" },
      }),
      makeReport("b", {
        full_context: {
          status: "run",
          evidenceCoverage: 1,
          rootCauseCorrect: false,
          inputTokens: 300,
        },
        retrieval_baseline: { status: "unrun" },
        limited_context: { status: "unrun" },
      }),
    ];

    const summary = summarizeBenchmarkReports(reports);

    expect(summary.strategies.map((strategy) => strategy.id)).toEqual([
      "full_context",
      "retrieval_baseline",
    ]);
    expect(summary.strategies[0].medianPromptTokens).toBe(200);
    expect(summary.strategies[1].medianPromptTokens).toBeNull();

    const row = summary.rows[0];
    expect(row.caseId).toBe("interruption");

    const full = row.cells.full_context;
    expect(full).toMatchObject({
      attempted: 2,
      completed: 2,
      errors: 0,
      evidenceCoverageMean: 0.75,
      rootCauseCorrect: 1,
      rootCauseScored: 2,
    });

    const retrieval = row.cells.retrieval_baseline;
    expect(retrieval).toMatchObject({
      attempted: 1,
      completed: 0,
      errors: 1,
      evidenceCoverageMean: null,
      rootCauseCorrect: 0,
      rootCauseScored: 0,
    });

    // The unrun strategy has an empty cell and no column of its own.
    expect(row.cells.limited_context.attempted).toBe(0);
  });
});

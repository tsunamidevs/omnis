import { describe, expect, it } from "vitest";
import {
  buildBenchmarkReports,
  buildSourceTexts,
  citedNodeIds,
  parseRecordedBundle,
  toWorkspaceBundle,
} from "./recorded";

function makeRaw() {
  return {
    schemaVersion: "1.0",
    kind: "recorded",
    dataset: { name: "mereglass", seed: 1701, tier: "1m" },
    workspace: { id: "ws-mereglass", name: "Mereglass Cooperative" },
    snapshots: [
      {
        id: "mereglass-2026-12-12",
        workspaceId: "ws-mereglass",
        label: "Mereglass 2026-12-12",
        createdAt: "2026-12-12T14:30:00Z",
        sourceCount: 1,
        estimatedTokens: 120,
      },
    ],
    activeSnapshotId: "mereglass-2026-12-12",
    corpusHash: "corpus-hash",
    manifest: {
      schemaVersion: "1.0",
      snapshotId: "mereglass-2026-12-12",
      observedAt: "2026-12-12T14:30:00Z",
      corpusHash: "corpus-hash",
      estimatedTokens: 120,
      tokenizer: "o200k_base",
      sources: [
        {
          id: "src-a",
          snapshotId: "mereglass-2026-12-12",
          relativePath: "00/operations/bracken-001.cfg",
          kind: "switch",
          sha256: "sha",
          byteCount: 40,
          lineCount: 5,
          estimatedTokens: 10,
        },
      ],
    },
    sites: [{ id: "site:bracken", name: "Bracken", nodeCount: 1 }],
    graph: {
      nodes: [
        {
          id: "switch:sw-bracken-01",
          kind: "switch",
          label: "sw-bracken-01",
          attributes: { site: "bracken" },
          evidence: [{ sourceId: "src-a", startLine: 1, endLine: 2 }],
        },
      ],
      edges: [],
    },
    cases: [
      {
        id: "interruption",
        name: "Cross-system service interruption",
        question: "Why did verification stop?",
        snapshotIds: ["mereglass-2026-12-12"],
        runs: [
          {
            strategy: "full",
            label: "Full context",
            result: {
              schemaVersion: "1.0",
              snapshotIds: ["mereglass-2026-12-12"],
              summary: "The uplink was removed.",
              findings: [
                {
                  id: "f1",
                  statement: "The uplink VLAN was pruned.",
                  status: "observed",
                  evidence: [{ sourceId: "src-a", startLine: 2, endLine: 2 }],
                  affectedNodeIds: ["switch:sw-bracken-01"],
                },
              ],
              nodes: [],
              edges: [],
              alternatives: [],
              missingEvidence: [],
            },
            provenance: {
              provider: "savant",
              modelId: "subq-savant-1.4",
              mode: "recorded",
              strategy: "full",
              corpusHash: "corpus-hash",
              promptHash: "prompt-full",
              elapsedMs: 1200,
              usage: { prompt_tokens: 100, completion_tokens: 20 },
            },
            scores: {
              rootCauseCorrect: true,
              requiredFactsRecovered: 0.5,
              citationValidity: 1,
              affectedServicePrecision: 1,
            },
          },
          {
            strategy: "retrieval",
            label: "Retrieval baseline",
            result: {
              schemaVersion: "1.0",
              snapshotIds: ["mereglass-2026-12-12"],
              summary: "Not enough evidence.",
              findings: [],
              nodes: [],
              edges: [],
              alternatives: [],
              missingEvidence: ["The change record"],
            },
            provenance: {
              modelId: "subq-savant-1.4",
              mode: "recorded",
              strategy: "retrieval",
              elapsedMs: 400,
              usage: { prompt_tokens: 30, completion_tokens: 10 },
            },
            scores: { rootCauseCorrect: false, requiredFactsRecovered: 0 },
          },
        ],
      },
    ],
    excerpts: {
      "src-a": [{ startLine: 2, endLine: 3, lines: ["interface Gi4", " switchport trunk allowed vlan remove 176"] }],
    },
    reports: [
      {
        reportId: "live-1m",
        seed: 1701,
        tier: "1m",
        providerMode: "live",
        evaluationVersion: "1.1",
        settings: { modelId: "subq-savant-1.4" },
        runs: [
          {
            caseId: "interruption",
            strategy: "full",
            status: "ok",
            scores: { rootCauseCorrect: true, requiredFactsRecovered: 1, citationValidity: 1 },
            provenance: {
              elapsedMs: 1200,
              usage: { prompt_tokens: 100, completion_tokens: 20 },
              requestedAt: "2026-12-12T15:00:00Z",
              estimatedInputTokens: 1000,
            },
          },
          {
            caseId: "interruption",
            strategy: "retrieval",
            status: "error",
            error: "Live operation failed",
            scores: null,
          },
          {
            caseId: "inventory",
            strategy: "full",
            status: "ok",
            scores: { requiredFactsRecovered: 0.75 },
            provenance: { estimatedInputTokens: 1000 },
          },
        ],
      },
    ],
  };
}

describe("recorded bundle loader", () => {
  it("rejects data that is not a recorded bundle", () => {
    expect(parseRecordedBundle(null)).toBeNull();
    expect(parseRecordedBundle({ kind: "mock" })).toBeNull();
    expect(parseRecordedBundle({ ...makeRaw(), cases: [] })).toBeNull();
  });

  it("accepts a bundle and keeps excerpt line numbers", () => {
    const bundle = parseRecordedBundle(makeRaw());
    expect(bundle).not.toBeNull();
    const texts = buildSourceTexts(bundle!);
    const lines = texts["src-a"].split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe("");
    expect(lines[1]).toBe("interface Gi4");
    expect(lines[2]).toContain("remove 176");
  });

  it("uses the real graph for the workspace and keeps the run findings", () => {
    const bundle = parseRecordedBundle(makeRaw())!;
    const workspace = toWorkspaceBundle(bundle, "interruption", "full");
    expect(workspace.analysis.nodes.map((node) => node.id)).toEqual(["switch:sw-bracken-01"]);
    expect(workspace.analysis.findings[0].affectedNodeIds).toEqual(["switch:sw-bracken-01"]);
    expect(workspace.contextUsage.providerReportedInputTokens).toBe(100);
    expect(workspace.question.mode).toBe("recorded");
    expect(workspace.analysis.summary).toBe("The uplink was removed.");
  });

  it("maps saved report runs onto benchmark cells and hatches missing ones", () => {
    const bundle = parseRecordedBundle(makeRaw())!;
    const [report] = buildBenchmarkReports(bundle);
    const interruption = report.cases.find((item) => item.id === "interruption")!;
    expect(interruption.modes.full_context.status).toBe("run");
    expect(interruption.modes.full_context.accuracy).toBe(1);
    expect(interruption.modes.full_context.inputTokens).toBe(100);
    expect(interruption.modes.retrieval_baseline.status).toBe("unrun");
    expect(interruption.modes.retrieval_baseline.note).toContain("failed");
    expect(interruption.modes.limited_context.status).toBe("unrun");
    const inventory = report.cases.find((item) => item.id === "inventory")!;
    expect(inventory.modes.full_context.accuracy).toBe(0.75);
  });

  it("finds nodes touched by a run's citations", () => {
    const bundle = parseRecordedBundle(makeRaw())!;
    const run = bundle.cases[0].runs[0];
    expect(citedNodeIds(bundle, run)).toEqual(["switch:sw-bracken-01"]);
  });
});

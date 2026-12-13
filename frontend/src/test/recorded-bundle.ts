/** Small recorded bundle used by the dashboard tests. */
export const recordedBundleRaw = {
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
        attributes: { site: "bracken", siteName: "Bracken" },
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
            modelId: "subq-savant-1.4",
            mode: "recorded",
            strategy: "full",
            corpusHash: "corpus-hash",
            promptHash: "prompt-full",
            elapsedMs: 1200,
            usage: { prompt_tokens: 100, completion_tokens: 20 },
          },
          scores: { rootCauseCorrect: true, requiredFactsRecovered: 0.5, citationValidity: 1 },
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
    "src-a": [
      { startLine: 2, endLine: 3, lines: ["interface Gi4", " switchport trunk allowed vlan remove 176"] },
    ],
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
      ],
    },
  ],
};

/**
 * Loader for the committed recorded demo bundle (`fixtures/recorded/bundle.json`).
 *
 * The bundle contains the parsed Mereglass graph, its source manifest, cited
 * source excerpts and genuine saved model runs. Nothing here is live: every run
 * is replayed from a saved response and labelled `recorded`.
 */

import type {
  AnalysisResult,
  BenchmarkCase,
  BenchmarkMode,
  BenchmarkReport,
  ContextUsage,
  DataOrigin,
  DependencyPath,
  InfraEdge,
  InfraNode,
  Question,
  Snapshot,
  SourceDocument,
  SourceRef,
  Workspace,
  WorkspaceBundle,
} from "./types";

export interface RecordedUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  prompt_tokens_details?: Record<string, number>;
  completion_tokens_details?: Record<string, number>;
}

export interface RecordedProvenance {
  provider?: string | null;
  modelId?: string | null;
  mode?: string | null;
  strategy?: string | null;
  corpusHash?: string | null;
  promptHash?: string | null;
  promptVersion?: string | null;
  requestedAt?: string | null;
  elapsedMs?: number | null;
  estimatedInputTokens?: number | null;
  selectedSourceCount?: number | null;
  usage?: RecordedUsage | null;
}

export type RecordedScores = Record<string, unknown>;

export interface RecordedRun {
  strategy: string;
  label: string;
  result: AnalysisResult;
  provenance: RecordedProvenance;
  scores: RecordedScores | null;
}

export interface RecordedCase {
  id: string;
  name: string;
  question: string;
  snapshotIds: string[];
  runs: RecordedRun[];
}

export interface RecordedReportRun {
  caseId?: string;
  strategy?: string;
  status?: string;
  scores?: RecordedScores | null;
  provenance?: RecordedProvenance | null;
  error?: string | null;
}

export interface RecordedReport {
  reportId: string;
  seed?: number;
  tier?: string;
  providerMode?: string;
  evaluationVersion?: string;
  settings?: Record<string, unknown>;
  runs: RecordedReportRun[];
}

export interface RecordedExcerpt {
  startLine: number;
  endLine: number;
  lines: string[];
}

export interface RecordedBundle {
  schemaVersion: string;
  dataset: { name: string; seed?: number; tier?: string };
  workspace: Workspace;
  snapshots: Snapshot[];
  activeSnapshotId: string;
  corpusHash: string;
  manifest: {
    schemaVersion: string;
    snapshotId: string;
    observedAt: string;
    corpusHash: string;
    estimatedTokens: number;
    tokenizer: string;
    sources: SourceDocument[];
  };
  /** Sources from historical snapshots that a recorded run can cite. */
  additionalSources?: SourceDocument[];
  sites: { id: string; name: string; nodeCount: number }[];
  graph: { nodes: InfraNode[]; edges: InfraEdge[] };
  cases: RecordedCase[];
  excerpts: Record<string, RecordedExcerpt[]>;
  reports: RecordedReport[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Validates the minimum shape needed by the dashboard. Returns null when absent. */
export function parseRecordedBundle(raw: unknown): RecordedBundle | null {
  if (!isObject(raw) || raw.kind !== "recorded") return null;
  if (!isObject(raw.graph)) return null;
  const graph = raw.graph;
  if (!Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) return null;
  if (!Array.isArray(raw.cases) || raw.cases.length === 0) return null;
  if (!isObject(raw.excerpts)) return null;
  if (!isObject(raw.manifest) || !Array.isArray(raw.manifest.sources)) return null;
  if (!isObject(raw.workspace)) return null;
  if (!Array.isArray(raw.snapshots)) return null;
  if (typeof raw.activeSnapshotId !== "string") return null;
  return raw as unknown as RecordedBundle;
}

/** Sparse source text: excerpt lines keep their original line numbers. */
export function buildSourceTexts(bundle: RecordedBundle): Record<string, string> {
  const texts: Record<string, string> = {};
  for (const [sourceId, excerpts] of Object.entries(bundle.excerpts)) {
    const maxLine = excerpts.reduce((max, excerpt) => Math.max(max, excerpt.endLine), 0);
    const lines = Array.from({ length: maxLine }, () => "");
    for (const excerpt of excerpts) {
      excerpt.lines.forEach((text, index) => {
        lines[excerpt.startLine - 1 + index] = text;
      });
    }
    texts[sourceId] = lines.join("\n");
  }
  return texts;
}

export function findCase(bundle: RecordedBundle, caseId: string | null): RecordedCase {
  return bundle.cases.find((item) => item.id === caseId) ?? bundle.cases[0];
}

export function findRun(item: RecordedCase, strategy: string): RecordedRun {
  return item.runs.find((run) => run.strategy === strategy) ?? item.runs[0];
}

export function runStrategies(item: RecordedCase): string[] {
  return item.runs.map((run) => run.strategy);
}

function contextUsage(bundle: RecordedBundle, run: RecordedRun): ContextUsage {
  const usage = run.provenance.usage ?? undefined;
  const reported = usage?.prompt_tokens !== undefined;
  return {
    modelId: run.provenance.modelId ?? "subq-savant-1.4",
    contextLimit: 4_000_000,
    estimatedTokens: bundle.manifest.estimatedTokens,
    providerReportedInputTokens: usage?.prompt_tokens ?? null,
    providerReportedOutputTokens: usage?.completion_tokens ?? null,
    providerReportedOrigin: reported ? "provider" : undefined,
    note: reported
      ? "Provider-reported usage from the recorded response."
      : "No provider usage was recorded for this run.",
  };
}

/** Shortest documented edge path between two graph nodes, if one exists. */
function edgePath(
  nodesById: Map<string, InfraNode>,
  edges: InfraEdge[],
  from: string,
  to: string,
): string[] {
  if (!nodesById.has(from) || !nodesById.has(to)) return [];
  const adjacency = new Map<string, { next: string; edgeId: string }[]>();
  for (const edge of edges) {
    for (const [a, b] of [
      [edge.from, edge.to],
      [edge.to, edge.from],
    ]) {
      const list = adjacency.get(a) ?? [];
      list.push({ next: b, edgeId: edge.id });
      adjacency.set(a, list);
    }
  }
  const queue: string[] = [from];
  const previous = new Map<string, { node: string; edgeId: string }>();
  const seen = new Set([from]);
  while (queue.length > 0) {
    const current = queue.shift() as string;
    if (current === to) break;
    for (const step of adjacency.get(current) ?? []) {
      if (seen.has(step.next)) continue;
      seen.add(step.next);
      previous.set(step.next, { node: current, edgeId: step.edgeId });
      queue.push(step.next);
    }
  }
  if (!seen.has(to)) return [];
  const path: string[] = [];
  let cursor = to;
  while (cursor !== from) {
    const step = previous.get(cursor);
    if (!step) return [];
    path.unshift(step.edgeId);
    cursor = step.node;
  }
  return path;
}

function dependencyPaths(bundle: RecordedBundle, run: RecordedRun): DependencyPath[] {
  const nodesById = new Map(bundle.graph.nodes.map((node) => [node.id, node]));
  const paths: DependencyPath[] = [];
  for (const finding of run.result.findings) {
    const affected = finding.affectedNodeIds.filter((id) => nodesById.has(id));
    if (affected.length < 2) continue;
    const edgeIds = edgePath(nodesById, bundle.graph.edges, affected[0], affected[affected.length - 1]);
    if (edgeIds.length === 0) continue;
    paths.push({
      id: `path-${finding.id}`,
      label: affected.map((id) => nodesById.get(id)?.label ?? id).join(" → "),
      nodeIds: affected,
      edgeIds,
      note: finding.statement,
    });
    if (paths.length >= 6) break;
  }
  return paths;
}

/** The real graph plus one saved run's findings, for the existing graph views. */
export function toWorkspaceBundle(
  bundle: RecordedBundle,
  caseId: string | null,
  strategy: string,
): WorkspaceBundle {
  const item = findCase(bundle, caseId);
  const run = findRun(item, strategy);
  const analysis: AnalysisResult = {
    schemaVersion: run.result.schemaVersion,
    snapshotIds: run.result.snapshotIds,
    summary: run.result.summary,
    findings: run.result.findings,
    nodes: bundle.graph.nodes,
    edges: bundle.graph.edges,
    alternatives: run.result.alternatives,
    missingEvidence: run.result.missingEvidence,
  };
  const question: Question = {
    id: `q-${item.id}`,
    text: item.question,
    snapshotId: bundle.activeSnapshotId,
    mode: "recorded",
    askedAt: run.provenance.requestedAt ?? "",
  };
  return {
    workspace: bundle.workspace,
    snapshots: bundle.snapshots,
    activeSnapshotId: bundle.activeSnapshotId,
    sources: [...bundle.manifest.sources, ...(bundle.additionalSources ?? [])],
    sourceTexts: buildSourceTexts(bundle),
    analysis,
    question,
    contextUsage: contextUsage(bundle, run),
    timeline: [],
    dependencyPaths: dependencyPaths(bundle, run),
    benchmark: buildBenchmarkReports(bundle)[0],
  };
}

const MODES: BenchmarkMode[] = [
  {
    id: "full_context",
    label: "Full context",
    shortLabel: "Full",
    description: "All selected source material in one request.",
  },
  {
    id: "retrieval_baseline",
    label: "Retrieval baseline",
    shortLabel: "Retrieval",
    description: "Local lexical retrieval selects chunks under a smaller input budget.",
  },
  {
    id: "limited_context",
    label: "Limited context",
    shortLabel: "Limited",
    description: "A deterministically truncated snapshot under the same smaller budget.",
  },
  {
    id: "deterministic_graph",
    label: "Deterministic graph",
    shortLabel: "Graph",
    description: "Local typed-edge traversal answers graph-solvable tasks without a model.",
  },
];

const MODE_FOR_STRATEGY: Record<string, string> = {
  full: "full_context",
  retrieval: "retrieval_baseline",
  limited: "limited_context",
  graph: "deterministic_graph",
};

const CASE_NAMES: Record<string, string> = {
  interruption: "Cross-system service interruption",
  drift: "Historical configuration drift",
  maintenance: "Maintenance impact",
  ambiguous: "Ambiguous failure",
  inventory: "Aggregate inventory question",
};

function number(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function accuracyOf(scores: RecordedScores | null | undefined): number | undefined {
  if (!scores) return undefined;
  const recovered = number(scores.requiredFactsRecovered);
  if (recovered !== undefined) return recovered;
  if (scores.rootCauseCorrect === true) return 1;
  if (scores.rootCauseCorrect === false) return 0;
  return undefined;
}

/** Maps the backend report `runs`/`scores` shape onto the dashboard's benchmark view model. */
export function buildBenchmarkReports(bundle: RecordedBundle): BenchmarkReport[] {
  const questions = new Map(bundle.cases.map((item) => [item.id, item.question]));
  return bundle.reports.map((report) => {
    const caseOrder: string[] = [];
    for (const run of report.runs) {
      if (run.caseId && !caseOrder.includes(run.caseId)) caseOrder.push(run.caseId);
    }
    const cases: BenchmarkCase[] = caseOrder.map((caseId) => {
      const runs = report.runs.filter((run) => run.caseId === caseId);
      const modes: BenchmarkCase["modes"] = {};
      for (const mode of MODES) {
        const run = runs.find((candidate) => MODE_FOR_STRATEGY[candidate.strategy ?? ""] === mode.id);
        if (!run || run.status !== "ok" || !run.scores) {
          modes[mode.id] = {
            status: "unrun",
            errored: run?.status === "error",
            note: run?.error ?? run?.status ?? "no run recorded",
          };
          continue;
        }
        const usage = run.provenance?.usage;
        modes[mode.id] = {
          status: "run",
          accuracy: accuracyOf(run.scores),
          citationValidity: number(run.scores.citationValidity),
          latencyMs: run.provenance?.elapsedMs ?? undefined,
          inputTokens: usage?.prompt_tokens,
          outputTokens: usage?.completion_tokens,
          rootCauseCorrect:
            typeof run.scores.rootCauseCorrect === "boolean" ? run.scores.rootCauseCorrect : null,
          evidenceCoverage: number(run.scores.expectedEvidenceCoverage),
          note:
            run.scores.rootCauseCorrect === true
              ? "root cause matched"
              : run.scores.rootCauseCorrect === false
                ? "root cause not matched"
                : undefined,
        };
      }
      const corpusTokens =
        number(runs.find((run) => run.strategy === "full")?.provenance?.estimatedInputTokens) ?? 0;
      return {
        id: caseId,
        name: CASE_NAMES[caseId] ?? caseId,
        question: questions.get(caseId) ?? "",
        corpusTokens,
        modes,
      };
    });
    const requestedAt = report.runs.find((run) => run.provenance?.requestedAt)?.provenance?.requestedAt;
    const origin: DataOrigin = "backend";
    const scorerVersion = report.runs
      .map((run) => run.scores?.scorerVersion)
      .find((value): value is string => typeof value === "string");
    const versionLabel = scorerVersion
      ? `answer key ${report.evaluationVersion ?? "?"} · scorer ${scorerVersion}`
      : `evaluation ${report.evaluationVersion ?? "?"}`;
    return {
      reportId: report.reportId,
      createdAt: requestedAt ?? "",
      modelId: String(report.settings?.modelId ?? "subq-savant-1.4"),
      origin,
      modes: MODES,
      cases,
      evaluationVersion: report.evaluationVersion,
      scorerVersion,
      note: `${report.providerMode ?? "recorded"} runs · seed ${report.seed ?? "?"} · ${
        report.tier ?? "?"
      } tier · ${versionLabel}. Scores are read from the saved report; unrun cells have no result.`,
    };
  });
}

/** Node IDs touched by a run's citations, matched by source ID and line overlap. */
export function citedNodeIds(bundle: RecordedBundle, run: RecordedRun): string[] {
  const cited: SourceRef[] = run.result.findings.flatMap((finding) => finding.evidence);
  if (cited.length === 0) return [];
  return bundle.graph.nodes
    .filter((node) =>
      node.evidence.some((ref) =>
        cited.some(
          (other) =>
            other.sourceId === ref.sourceId &&
            ref.startLine <= other.endLine &&
            other.startLine <= ref.endLine,
        ),
      ),
    )
    .map((node) => node.id);
}

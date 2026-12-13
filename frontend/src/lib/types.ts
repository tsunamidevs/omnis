/**
 * Frontend data contract.
 *
 * Mirrors the suggested entities in the product brief (section 6). The shared
 * contract written by the backend team may add fields; unknown fields are
 * tolerated by the UI and optional fields are marked with `?`.
 */

export interface SourceRef {
  sourceId: string;
  /** 1-based, inclusive. */
  startLine: number;
  /** 1-based, inclusive. */
  endLine: number;
}

export interface SourceDocument {
  id: string;
  snapshotId: string;
  relativePath: string;
  kind: string;
  sha256: string;
  byteCount: number;
  lineCount: number;
  estimatedTokens?: number;
  observedAt?: string;
}

export interface InfraNode {
  id: string;
  kind: string;
  label: string;
  attributes: Record<string, unknown>;
  evidence: SourceRef[];
}

export type EdgeStatus = 'observed' | 'inferred' | 'conflicting';

export interface InfraEdge {
  id: string;
  from: string;
  to: string;
  kind: string;
  status: EdgeStatus;
  evidence: SourceRef[];
  notes?: string;
}

export type FindingStatus = 'observed' | 'inferred' | 'unknown';

export interface Finding {
  id: string;
  statement: string;
  status: FindingStatus;
  evidence: SourceRef[];
  affectedNodeIds: string[];
  uncertainty?: string;
}

export interface AnalysisResult {
  schemaVersion: string;
  snapshotIds: string[];
  summary: string;
  findings: Finding[];
  nodes: InfraNode[];
  edges: InfraEdge[];
  alternatives: string[];
  missingEvidence: string[];
}

/* ------------------------------------------------------------------ */
/* Browser-side view models                                            */
/* ------------------------------------------------------------------ */

export type AnalysisMode = 'mock' | 'recorded' | 'live';

export type DataOrigin = 'backend' | 'fixture';

export interface Workspace {
  id: string;
  name: string;
  description?: string;
}

export interface Snapshot {
  id: string;
  workspaceId: string;
  label: string;
  createdAt: string;
  sourceCount: number;
  estimatedTokens: number;
  note?: string;
}

export interface ContextUsage {
  modelId: string;
  contextLimit: number;
  /** Locally estimated from source text. Never presented as exact. */
  estimatedTokens: number;
  /** Only present when a provider actually reported usage. */
  providerReportedInputTokens?: number | null;
  providerReportedOutputTokens?: number | null;
  /** Where the provider numbers would come from; `fixture` is labelled mock. */
  providerReportedOrigin?: 'provider' | 'fixture';
  note?: string;
}

export interface SourcePayload {
  document: SourceDocument;
  text: string;
}

export type TimelineStatus = 'observed' | 'inferred' | 'unknown';

export interface TimelineEvent {
  id: string;
  at: string;
  title: string;
  detail?: string;
  status: TimelineStatus;
  nodeIds: string[];
  evidence: SourceRef[];
}

export interface DependencyPath {
  id: string;
  label: string;
  nodeIds: string[];
  edgeIds: string[];
  note?: string;
}

export interface Question {
  id: string;
  text: string;
  snapshotId: string;
  mode: AnalysisMode;
  askedAt: string;
}

export interface ImpactAlternatePath {
  nodeId: string;
  viaNodeId: string;
  edgeId: string;
}

export interface ImpactResult {
  rootNodeId: string;
  directNodeIds: string[];
  indirectNodeIds: string[];
  depthByNodeId: Record<string, number>;
  alternatePaths: ImpactAlternatePath[];
  unknowns: string[];
  traversedEdgeIds: string[];
}

export interface SelectedEdgeInfo {
  id: string;
  status: EdgeStatus;
  kinds: string[];
  count: number;
  edgeIds: string[];
}

export type BenchmarkCellStatus = 'run' | 'unrun';

export interface BenchmarkCell {
  status: BenchmarkCellStatus;
  /** 0..1, only when the cell was actually run. */
  accuracy?: number;
  /** 0..1 citation validity, only when run. */
  citationValidity?: number;
  latencyMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  note?: string;
  /** Automatic-scorer root-cause verdict; null when the case has no single root cause. */
  rootCauseCorrect?: boolean | null;
  /** 0..1 fraction of the expected evidence that the answer cited. */
  evidenceCoverage?: number;
  /** A run was attempted and failed, as opposed to never being run. */
  errored?: boolean;
}

export interface BenchmarkMode {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
}

export interface BenchmarkCase {
  id: string;
  name: string;
  question: string;
  corpusTokens: number;
  modes: Record<string, BenchmarkCell>;
  note?: string;
}

export interface BenchmarkReport {
  reportId: string;
  createdAt: string;
  modelId: string;
  origin: DataOrigin;
  modes: BenchmarkMode[];
  cases: BenchmarkCase[];
  note: string;
  /** Version of the answer key the runs were scored against. */
  evaluationVersion?: string;
  /** Version of the automatic scorer, when the saved scores recorded one. */
  scorerVersion?: string;
}

export interface WorkspaceBundle {
  workspace: Workspace;
  snapshots: Snapshot[];
  activeSnapshotId: string;
  sources: SourceDocument[];
  sourceTexts: Record<string, string>;
  analysis: AnalysisResult;
  question: Question;
  contextUsage: ContextUsage;
  timeline: TimelineEvent[];
  dependencyPaths: DependencyPath[];
  benchmark: BenchmarkReport;
}

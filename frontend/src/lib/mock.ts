import graphJson from "../../mock/example-graph.json";
import analysisJson from "../../mock/example-analysis.json";
import workspaceJson from "../../mock/example-workspace.json";
import sourcesJson from "../../mock/example-sources.json";
import benchmarkJson from "../../mock/example-benchmark.json";

import { estimateTokens } from "./format";
import type {
  AnalysisResult,
  BenchmarkReport,
  ContextUsage,
  DependencyPath,
  Finding,
  InfraEdge,
  InfraNode,
  Question,
  Snapshot,
  SourceDocument,
  TimelineEvent,
  Workspace,
  WorkspaceBundle,
} from "./types";

interface RawSourceDocument {
  id: string;
  relativePath: string;
  kind: string;
  sha256: string;
  observedAt?: string;
}

interface RawSourceFile {
  snapshotId: string;
  documents: RawSourceDocument[];
  texts: Record<string, string[]>;
}

interface RawWorkspaceFile {
  workspace: Workspace;
  snapshots: Snapshot[];
  activeSnapshotId: string;
  question: Question;
  contextUsage: ContextUsage;
  timeline: TimelineEvent[];
  dependencyPaths: DependencyPath[];
}

interface RawGraphFile {
  schemaVersion: string;
  snapshotIds: string[];
  nodes: InfraNode[];
  edges: InfraEdge[];
}

interface RawAnalysisFile {
  schemaVersion: string;
  snapshotIds: string[];
  summary: string;
  findings: Finding[];
  alternatives: string[];
  missingEvidence: string[];
}

/** Rough local estimate. Never presented as a provider token count. */

function byteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).length;
  }
  return text.length;
}

/**
 * Loads the bundled fixture workspace. All values are synthetic and the UI
 * labels them as mock data.
 */
export function loadFixtureBundle(): WorkspaceBundle {
  const rawSources = sourcesJson as unknown as RawSourceFile;
  const sourceTexts: Record<string, string> = {};
  const sources: SourceDocument[] = rawSources.documents.map((doc) => {
    const lines = rawSources.texts[doc.id] ?? [];
    const text = lines.join("\n");
    sourceTexts[doc.id] = text;
    return {
      id: doc.id,
      snapshotId: rawSources.snapshotId,
      relativePath: doc.relativePath,
      kind: doc.kind,
      sha256: doc.sha256,
      byteCount: byteLength(text),
      lineCount: lines.length,
      estimatedTokens: estimateTokens(text),
      observedAt: doc.observedAt,
    };
  });

  const totalEstimatedTokens = sources.reduce(
    (sum, source) => sum + (source.estimatedTokens ?? 0),
    0,
  );

  const rawWorkspace = workspaceJson as unknown as RawWorkspaceFile;
  const snapshots = rawWorkspace.snapshots.map((snapshot) =>
    snapshot.id === rawWorkspace.activeSnapshotId
      ? {
          ...snapshot,
          sourceCount: sources.length,
          estimatedTokens: totalEstimatedTokens,
        }
      : snapshot,
  );

  const contextUsage: ContextUsage = {
    ...rawWorkspace.contextUsage,
    estimatedTokens: totalEstimatedTokens,
  };

  const graph = graphJson as unknown as RawGraphFile;
  const analysisPart = analysisJson as unknown as RawAnalysisFile;
  const analysis: AnalysisResult = {
    schemaVersion: analysisPart.schemaVersion,
    snapshotIds: analysisPart.snapshotIds,
    summary: analysisPart.summary,
    findings: analysisPart.findings,
    nodes: graph.nodes,
    edges: graph.edges,
    alternatives: analysisPart.alternatives,
    missingEvidence: analysisPart.missingEvidence,
  };

  return {
    workspace: rawWorkspace.workspace,
    snapshots,
    activeSnapshotId: rawWorkspace.activeSnapshotId,
    sources,
    sourceTexts,
    analysis,
    question: rawWorkspace.question,
    contextUsage,
    timeline: rawWorkspace.timeline,
    dependencyPaths: rawWorkspace.dependencyPaths,
    benchmark: benchmarkJson as unknown as BenchmarkReport,
  };
}

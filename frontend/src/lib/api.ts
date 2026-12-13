import { loadFixtureBundle } from "./mock";
import { parseRecordedBundle, type RecordedBundle } from "./recorded";
import type {
  AnalysisMode,
  AnalysisResult,
  BenchmarkReport,
  DataOrigin,
  InfraEdge,
  InfraNode,
  SourceDocument,
  SourcePayload,
  WorkspaceBundle,
} from "./types";

/**
 * Thin HTTP client.
 *
 * The UI must work with no backend running, so every call falls back to the
 * bundled fixture. Endpoint shapes follow the product brief (section 6) and are
 * provisional until the shared contract lands in docs/contracts.md.
 */
export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE ?? "http://127.0.0.1:8000";

/** Set when the dashboard is built as a static site: no backend calls at all. */
export const STATIC_SITE = process.env.NEXT_PUBLIC_STATIC_SITE === "1";
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export interface LoadedBundle {
  bundle: WorkspaceBundle;
  origin: DataOrigin;
  note: string;
  backendReachable: boolean;
  /** Present when the committed recorded bundle is served by the frontend. */
  recorded?: RecordedBundle | null;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T | null> {
  if (STATIC_SITE || typeof fetch !== "function") return null;
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      signal,
      cache: "no-store",
      headers: { accept: "application/json" },
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/** Same-origin request for the recorded bundle served by the Next.js app. */
async function getSameOriginJson<T>(path: string): Promise<T | null> {
  if (typeof fetch !== "function") return null;
  try {
    const response = await fetch(path, {
      cache: "no-store",
      headers: { accept: "application/json" },
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

async function postJson<T>(path: string, body: unknown): Promise<T | null> {
  if (STATIC_SITE || typeof fetch !== "function") return null;
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      cache: "no-store",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function asSourceList(manifest: unknown): SourceDocument[] | null {
  if (Array.isArray(manifest)) return manifest as SourceDocument[];
  if (isObject(manifest) && Array.isArray(manifest.sources)) {
    return manifest.sources as SourceDocument[];
  }
  return null;
}

function asGraph(
  value: unknown,
): { nodes: InfraNode[]; edges: InfraEdge[] } | null {
  if (!isObject(value)) return null;
  if (!Array.isArray(value.nodes) || !Array.isArray(value.edges)) return null;
  return {
    nodes: value.nodes as InfraNode[],
    edges: value.edges as InfraEdge[],
  };
}

function asBenchmark(value: unknown): BenchmarkReport | null {
  if (!isObject(value)) return null;
  if (Array.isArray(value.cases) && Array.isArray(value.modes)) {
    return value as unknown as BenchmarkReport;
  }
  if (isObject(value.reports) && Array.isArray(value.reports)) {
    const first = value.reports[0];
    if (
      isObject(first) &&
      Array.isArray(first.cases) &&
      Array.isArray(first.modes)
    ) {
      return first as unknown as BenchmarkReport;
    }
  }
  return null;
}

/**
 * Tries the local backend and merges whatever is available over the fixture.
 * Any missing endpoint keeps the corresponding fixture data and says so in the
 * returned note.
 */
export async function loadWorkspaceBundle(
  signal?: AbortSignal,
): Promise<LoadedBundle> {
  const fixture = loadFixtureBundle();
  const snapshotId = fixture.activeSnapshotId;

  const [manifest, graph, benchmarks, recordedRaw] = await Promise.all([
    getJson<unknown>(`/api/snapshots/${snapshotId}/manifest`, signal),
    getJson<unknown>(`/api/snapshots/${snapshotId}/graph`, signal),
    getJson<unknown>("/api/benchmarks", signal),
    getSameOriginJson<unknown>(
      STATIC_SITE ? `${BASE_PATH}/recorded/bundle.json` : "/api/recorded",
    ),
  ]);
  const recorded = parseRecordedBundle(recordedRaw);

  if (signal?.aborted) {
    return {
      bundle: fixture,
      origin: "fixture",
      note: "Bundled fixture (load cancelled).",
      backendReachable: false,
      recorded,
    };
  }

  const sources = asSourceList(manifest);
  const graphData = asGraph(graph);
  const benchmark = asBenchmark(benchmarks);
  const backendReachable = Boolean(sources || graphData || benchmark);

  if (!backendReachable) {
    return {
      bundle: fixture,
      origin: "fixture",
      note: recorded
        ? STATIC_SITE
          ? "Static demo: recorded runs only, no backend and no model calls."
          : "Recorded bundle loaded from the dashboard; the local backend is offline."
        : "Backend not reachable on 127.0.0.1:8000; using the bundled fixture.",
      backendReachable: false,
      recorded,
    };
  }

  const missing: string[] = [];
  if (!sources) missing.push("manifest");
  if (!graphData) missing.push("graph");
  if (!benchmark) missing.push("benchmarks");

  const analysis: AnalysisResult = {
    ...fixture.analysis,
    ...(graphData
      ? { nodes: graphData.nodes, edges: graphData.edges }
      : {}),
  };

  const bundle: WorkspaceBundle = {
    ...fixture,
    sources: sources ?? fixture.sources,
    analysis,
    benchmark: benchmark ?? fixture.benchmark,
  };

  return {
    bundle,
    origin: "backend",
    note:
      missing.length === 0
        ? "Loaded from the local backend."
        : `Local backend loaded partially (missing: ${missing.join(", ")}); fixture data fills the gaps.`,
    backendReachable: true,
    recorded,
  };
}

/**
 * Loads one source document, falling back to the bundled text. The contract
 * returns `{document, lines: [{lineNumber, text}]}`; a plain `text` field is
 * also accepted for older shapes.
 */
export async function fetchSourcePayload(
  sourceId: string,
  fallback: SourcePayload | null,
): Promise<SourcePayload | null> {
  const result = await getJson<unknown>(`/api/sources/${sourceId}`);
  if (isObject(result) && isObject(result.document)) {
    const document = result.document as unknown as SourceDocument;
    if (typeof result.text === "string") {
      return { document, text: result.text };
    }
    if (Array.isArray(result.lines)) {
      const byLine = new Map<number, string>();
      for (const line of result.lines) {
        if (!isObject(line)) continue;
        const lineNumber = Number(line.lineNumber);
        if (Number.isInteger(lineNumber) && lineNumber > 0) {
          byLine.set(lineNumber, String(line.text ?? ""));
        }
      }
      const maxLine = Math.max(0, ...byLine.keys());
      const text = Array.from({ length: maxLine }, (_, index) =>
        byLine.get(index + 1) ?? "",
      ).join("\n");
      return { document, text };
    }
  }
  return fallback;
}

/**
 * Submits a question in mock or recorded mode. Live inference is intentionally
 * not reachable from the frontend. The API returns an AnalysisRun
 * (`{id, result, provenance}`); the result is unwrapped here.
 */
export async function submitQuestion(
  question: string,
  snapshotId: string,
  mode: AnalysisMode,
): Promise<AnalysisResult | null> {
  if (mode === "live") return null;
  const response = await postJson<unknown>("/api/analyses", {
    snapshotIds: [snapshotId],
    question,
    mode,
  });
  const candidate =
    isObject(response) && isObject(response.result)
      ? response.result
      : response;
  if (isObject(candidate) && Array.isArray(candidate.findings)) {
    return candidate as unknown as AnalysisResult;
  }
  return null;
}

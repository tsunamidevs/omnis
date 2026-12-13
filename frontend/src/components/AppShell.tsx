"use client";

import { useCallback, useEffect, useState } from "react";
import {
  API_BASE,
  STATIC_SITE,
  fetchSourcePayload,
  loadWorkspaceBundle,
  submitQuestion,
} from "../lib/api";
import { loadFixtureBundle } from "../lib/mock";
import {
  buildBenchmarkReports,
  citedNodeIds,
  findCase,
  findRun,
  toWorkspaceBundle,
  type RecordedBundle,
} from "../lib/recorded";
import type {
  AnalysisMode,
  DataOrigin,
  SourcePayload,
  SourceRef,
  WorkspaceBundle,
} from "../lib/types";
import { BenchmarkView } from "./BenchmarkView";
import { EvidenceDrawer } from "./EvidenceDrawer";
import { GraphView } from "./GraphView";
import { RecordedCompare } from "./RecordedCompare";
import { RightPanel } from "./RightPanel";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { WhatIfView } from "./WhatIfView";

type View = "graph" | "compare" | "whatif" | "benchmark";

const VIEWS: { id: View; label: string; hint: string }[] = [
  { id: "graph", label: "Graph", hint: "Infrastructure map and evidence" },
  { id: "compare", label: "Compare", hint: "Full context against the retrieval baseline" },
  { id: "whatif", label: "What-if", hint: "Deterministic impact estimate" },
  { id: "benchmark", label: "Benchmark", hint: "Paired comparison results" },
];

const MODE_NOTICE: Record<AnalysisMode, string> = {
  mock: "Mock mode: deterministic fixtures. Nothing shown is model output.",
  recorded:
    "Recorded mode: genuine saved responses are replayed and labelled. No model call is made.",
  live: "Live mode is off: it requires explicit approval and verified zero-cost access.",
};

export function AppShell() {
  const [mockBundle] = useState<WorkspaceBundle>(() => loadFixtureBundle());
  const [bundle, setBundle] = useState<WorkspaceBundle>(mockBundle);
  const [recorded, setRecorded] = useState<RecordedBundle | null>(null);
  const [caseId, setCaseId] = useState<string | null>(null);
  const [strategy, setStrategy] = useState<string>("full");
  const [origin, setOrigin] = useState<DataOrigin>("fixture");
  const [backendNote, setBackendNote] = useState("Checking the local backend…");
  const [mode, setMode] = useState<AnalysisMode>("mock");
  const [view, setView] = useState<View>("graph");

  // Allow links such as /?view=compare to open a specific tab.
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("view");
    if (VIEWS.some((item) => item.id === requested)) setView(requested as View);
  }, []);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>("sw-core-02");
  const [impactRootId, setImpactRootId] = useState("sw-core-02");
  const [question, setQuestion] = useState(bundle.question.text);
  const [askNote, setAskNote] = useState<string | null>(null);
  const [excludedSourceIds, setExcludedSourceIds] = useState<Set<string>>(new Set());
  const [evidence, setEvidence] = useState<SourceRef | null>(null);
  const [evidencePayloads, setEvidencePayloads] = useState<Record<string, SourcePayload>>({});

  const showRecorded = useCallback(
    (data: RecordedBundle, nextCaseId: string | null, nextStrategy: string) => {
      const item = findCase(data, nextCaseId);
      const run = findRun(item, nextStrategy);
      const workspace = toWorkspaceBundle(data, item.id, run.strategy);
      setBundle(workspace);
      setCaseId(item.id);
      setStrategy(run.strategy);
      setQuestion(workspace.question.text);
      const nodeIds = new Set(workspace.analysis.nodes.map((node) => node.id));
      const focus =
        run.result.findings
          .flatMap((finding) => finding.affectedNodeIds)
          .find((id) => nodeIds.has(id)) ??
        workspace.analysis.nodes[0]?.id ??
        null;
      setSelectedNodeId(focus);
      if (focus) setImpactRootId(focus);
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    loadWorkspaceBundle(controller.signal).then((loaded) => {
      if (cancelled) return;
      setOrigin(loaded.origin);
      setBackendNote(loaded.note);
      if (loaded.recorded) {
        setRecorded(loaded.recorded);
        setMode("recorded");
        const first = loaded.recorded.cases[0];
        const preferred =
          first.runs.find((run) => run.strategy === "full")?.strategy ?? first.runs[0].strategy;
        showRecorded(loaded.recorded, first.id, preferred);
      } else {
        setBundle(loaded.bundle);
        setQuestion(loaded.bundle.question.text);
      }
    });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [showRecorded]);

  const activeSnapshot =
    bundle.snapshots.find((snapshot) => snapshot.id === bundle.activeSnapshotId) ??
    bundle.snapshots[0];

  const activeCase = recorded ? findCase(recorded, caseId) : null;
  const activeRun = activeCase ? findRun(activeCase, strategy) : null;
  const benchmarkReports = recorded ? buildBenchmarkReports(recorded) : null;

  const changeMode = useCallback(
    (next: AnalysisMode) => {
      if (next === "live") return;
      setMode(next);
      if (next === "recorded" && recorded) {
        showRecorded(recorded, caseId, strategy);
      } else if (next === "mock") {
        setBundle(mockBundle);
        setQuestion(mockBundle.question.text);
        setSelectedNodeId("sw-core-02");
        setImpactRootId("sw-core-02");
      }
    },
    [recorded, caseId, strategy, showRecorded, mockBundle],
  );

  const changeCase = useCallback(
    (nextCaseId: string) => {
      if (!recorded) return;
      const item = findCase(recorded, nextCaseId);
      const run = findRun(item, strategy);
      setMode("recorded");
      showRecorded(recorded, item.id, run.strategy);
      setView("compare");
    },
    [recorded, strategy, showRecorded],
  );

  const changeStrategy = useCallback(
    (nextStrategy: string) => {
      if (!recorded) return;
      showRecorded(recorded, caseId, nextStrategy);
    },
    [recorded, caseId, showRecorded],
  );

  const openEvidence = useCallback(
    (ref: SourceRef) => {
      setEvidence(ref);
      const sourceDoc = bundle.sources.find((source) => source.id === ref.sourceId);
      if (!sourceDoc) return;
      const bundledText = bundle.sourceTexts[ref.sourceId];
      const fallback =
        bundledText !== undefined
          ? { document: sourceDoc, text: bundledText }
          : null;
      if (fallback) {
        setEvidencePayloads((current) =>
          current[ref.sourceId] ? current : { ...current, [ref.sourceId]: fallback },
        );
      }
      if (origin === "backend") {
        void fetchSourcePayload(ref.sourceId, fallback).then((payload) => {
          if (payload) {
            setEvidencePayloads((current) => ({
              ...current,
              [ref.sourceId]: payload,
            }));
          }
        });
      }
    },
    [bundle, origin],
  );

  const selectNode = useCallback((nodeId: string | null) => {
    setSelectedNodeId(nodeId);
  }, []);

  const selectNodeFromPanel = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
    setView("graph");
  }, []);

  async function handleAsk() {
    if (mode === "live") {
      setAskNote("Live mode is off. No request was sent.");
      return;
    }
    setAskNote("Requesting the local backend…");
    const result = await submitQuestion(question, bundle.activeSnapshotId, mode);
    if (result) {
      setBundle((current) => ({
        ...current,
        analysis: { ...current.analysis, ...result },
      }));
      setAskNote("Analysis updated from the local backend.");
    } else {
      setAskNote(
        "No backend analysis available. The bundled result is shown; no model call was made.",
      );
    }
  }

  const evidenceRanges = evidence
    ? (() => {
        const refs: SourceRef[] = [];
        const push = (ref: SourceRef) => {
          if (ref.sourceId !== evidence.sourceId) return;
          if (refs.some((item) => item.startLine === ref.startLine && item.endLine === ref.endLine)) {
            return;
          }
          refs.push(ref);
        };
        bundle.analysis.findings.forEach((finding) => finding.evidence.forEach(push));
        bundle.analysis.nodes.forEach((node) => node.evidence.forEach(push));
        bundle.analysis.edges.forEach((edge) => edge.evidence.forEach(push));
        bundle.timeline.forEach((event) => event.evidence.forEach(push));
        return refs.sort((a, b) => a.startLine - b.startLine);
      })()
    : [];

  if (!activeSnapshot) {
    return (
      <div className="flex h-dvh items-center justify-center text-xs text-muted">
        No snapshot is available in this workspace.
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-bg text-fg">
      <TopBar
        snapshot={activeSnapshot}
        mode={mode}
        onModeChange={changeMode}
        usage={bundle.contextUsage}
        origin={origin}
      />

      <div className="flex min-h-0 flex-1">
        <Sidebar
          workspace={bundle.workspace}
          snapshots={bundle.snapshots}
          activeSnapshotId={bundle.activeSnapshotId}
          sources={bundle.sources}
          excludedSourceIds={excludedSourceIds}
          onToggleSource={(sourceId) =>
            setExcludedSourceIds((current) => {
              const next = new Set(current);
              if (next.has(sourceId)) next.delete(sourceId);
              else next.add(sourceId);
              return next;
            })
          }
          origin={origin}
          apiNote={
            STATIC_SITE
              ? "static demo · no backend"
              : `${API_BASE.replace(/^https?:\/\//, "")} · ${
                  origin === "backend" ? "connected" : "offline fallback"
                }`
          }
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border bg-panel px-3 py-1">
            <div role="tablist" aria-label="Workspace views" className="flex items-center">
              {VIEWS.map((item) => (
                <button
                  key={item.id}
                  role="tab"
                  type="button"
                  aria-selected={view === item.id}
                  title={item.hint}
                  onClick={() => setView(item.id)}
                  className={`border-b-2 px-2.5 py-1.5 text-2xs font-medium ${
                    view === item.id
                      ? "border-accent text-fg"
                      : "border-transparent text-muted hover:text-fg"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <span className="min-w-0 truncate text-2xs text-faint">
              {MODE_NOTICE[mode]}
            </span>
            <span className="ml-auto hidden shrink-0 items-center gap-1 text-2xs text-faint xl:flex">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  origin === "backend" ? "bg-observed" : "bg-inferred"
                }`}
                aria-hidden
              />
              {backendNote}
            </span>
          </div>

          <div className="flex min-h-0 flex-1">
            <main className="flex min-w-0 flex-1 flex-col">
              {view === "graph" && (
                <GraphView
                  realGraph={mode === "recorded" && recorded !== null}
                  analysis={bundle.analysis}
                  findings={bundle.analysis.findings}
                  sources={bundle.sources}
                  selectedNodeId={selectedNodeId}
                  citedNodeIds={
                    mode === "recorded" && recorded && activeRun
                      ? citedNodeIds(recorded, activeRun)
                      : []
                  }
                  onSelectNode={selectNode}
                  onOpenEvidence={openEvidence}
                  onWhatIf={(nodeId) => {
                    setImpactRootId(nodeId);
                    setView("whatif");
                  }}
                />
              )}
              {view === "compare" &&
                (mode === "recorded" && recorded && activeCase ? (
                  <RecordedCompare
                    bundle={recorded}
                    caseId={activeCase.id}
                    strategy={activeRun?.strategy ?? strategy}
                    onCaseChange={changeCase}
                    onStrategyChange={changeStrategy}
                    onOpenEvidence={openEvidence}
                  />
                ) : (
                  <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-center text-xs text-muted">
                    {recorded
                      ? "Mock mode is active. Switch to Recorded to compare the saved runs."
                      : "The recorded bundle is not loaded. Use the Graph or Benchmark view, or start the dashboard from the repository root."}
                  </div>
                ))}
              {view === "whatif" && (
                <WhatIfView
                  realGraph={mode === "recorded" && recorded !== null}
                  analysis={bundle.analysis}
                  sources={bundle.sources}
                  rootNodeId={impactRootId}
                  onRootChange={setImpactRootId}
                  onSelectNode={selectNodeFromPanel}
                  onOpenEvidence={openEvidence}
                />
              )}
              {view === "benchmark" && (
                <BenchmarkView
                  report={bundle.benchmark}
                  reports={mode === "recorded" ? benchmarkReports ?? undefined : undefined}
                />
              )}
            </main>

            {view !== "benchmark" && view !== "compare" && (
              <RightPanel
                bundle={bundle}
                mode={mode}
                question={question}
                onQuestionChange={setQuestion}
                onAsk={() => void handleAsk()}
                askNote={askNote}
                selectedNodeId={selectedNodeId}
                onSelectNode={selectNodeFromPanel}
                onOpenEvidence={openEvidence}
              />
            )}
          </div>
        </div>
      </div>

      <footer className="flex items-center gap-3 border-t border-border bg-panel px-3 py-1 text-[10px] text-faint">
        <span className="flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-observed" aria-hidden />
          read-only
        </span>
        <span>no infrastructure changes</span>
        <span>·</span>
        <span>no model call made in this view</span>
        <span className="ml-auto mono">{STATIC_SITE ? "static demo" : API_BASE}</span>
        <span>·</span>
        <span>
          {mode === "recorded"
            ? "recorded bundle"
            : origin === "backend"
              ? "backend"
              : "fixture fallback"}
        </span>
        <span>·</span>
        <span>{mode} mode</span>
        <span>·</span>
        <span>schema {bundle.analysis.schemaVersion}</span>
      </footer>

      {evidence && (
        <EvidenceDrawer
          target={evidence}
          document={bundle.sources.find((source) => source.id === evidence.sourceId)}
          text={
            evidencePayloads[evidence.sourceId]?.text ??
            bundle.sourceTexts[evidence.sourceId]
          }
          ranges={evidenceRanges}
          excerptOnly={mode === "recorded"}
          onSelectRange={setEvidence}
          onClose={() => setEvidence(null)}
        />
      )}
    </div>
  );
}

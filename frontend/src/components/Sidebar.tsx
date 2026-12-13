"use client";

import { useMemo, useRef, useState } from "react";
import { formatInt, formatTokens, estimateTokens } from "../lib/format";
import type { DataOrigin, Snapshot, SourceDocument, Workspace } from "../lib/types";
import { KindGlyph, MockTag, SectionTitle } from "./badges";

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${bytes} B`;
}

interface PendingImport {
  name: string;
  size: number;
  tokens: number;
}

export function Sidebar({
  workspace,
  snapshots,
  activeSnapshotId,
  sources,
  excludedSourceIds,
  onToggleSource,
  origin,
  apiNote,
}: {
  workspace: Workspace;
  snapshots: Snapshot[];
  activeSnapshotId: string;
  sources: SourceDocument[];
  excludedSourceIds: Set<string>;
  onToggleSource: (sourceId: string) => void;
  origin: DataOrigin;
  apiNote: string;
}) {
  const [pendingImports, setPendingImports] = useState<PendingImport[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  const selectedSources = sources.filter((s) => !excludedSourceIds.has(s.id));
  const selectedTokens = selectedSources.reduce(
    (sum, source) => sum + (source.estimatedTokens ?? 0),
    0,
  );

  const totalTokens = useMemo(
    () => sources.reduce((sum, source) => sum + (source.estimatedTokens ?? 0), 0),
    [sources],
  );

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const entries = await Promise.all(
      Array.from(files).map(async (file) => {
        let tokens = 0;
        try {
          const text = await file.text();
          tokens = estimateTokens(text);
        } catch {
          tokens = 0;
        }
        return { name: file.name, size: file.size, tokens };
      }),
    );
    setPendingImports((current) => [...current, ...entries]);
    if (fileInput.current) fileInput.current.value = "";
  }

  return (
    <aside className="flex w-[268px] shrink-0 flex-col overflow-y-auto border-r border-border bg-panel scroll-thin">
      <div className="border-b border-border px-3 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-sm border border-accent/50 bg-accent/10 text-accent">
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden>
              <circle cx="8" cy="8" r="5.5" />
              <circle cx="8" cy="8" r="1.6" fill="currentColor" stroke="none" />
              <path d="M8 2.5v3M8 10.5v3M2.5 8h3M10.5 8h3" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold tracking-[0.14em] text-fg">OMNIS</div>
            <div className="text-2xs text-faint">infrastructure intelligence</div>
          </div>
          <span className="mono ml-auto self-start text-2xs text-faint">v0.1</span>
        </div>
      </div>

      <div className="border-b border-border px-3 py-3">
        <div className="label">Workspace</div>
        <div className="mt-1 flex items-center gap-1.5">
          <span className="truncate text-xs font-medium">{workspace.name}</span>
          <span className="chip border-border-strong text-faint">active</span>
        </div>
        {workspace.description && (
          <p className="mt-1 text-2xs leading-relaxed text-muted">
            {workspace.description}
          </p>
        )}
      </div>

      <div className="border-b border-border px-3 py-3">
        <SectionTitle title="Snapshots" count={snapshots.length} />
        <ul className="mt-2 space-y-1">
          {snapshots.map((snapshot) => {
            const active = snapshot.id === activeSnapshotId;
            return (
              <li key={snapshot.id}>
                <div
                  className={`rounded-sm border px-2 py-1.5 ${
                    active
                      ? "border-accent/40 bg-accent/5"
                      : "border-border bg-panel-2/40"
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        active ? "bg-accent" : "border border-border-strong"
                      }`}
                      aria-hidden
                    />
                    <span className={`truncate text-2xs font-medium ${active ? "text-fg" : "text-muted"}`}>
                      {snapshot.label}
                    </span>
                    {!active && (
                      <span className="ml-auto shrink-0 text-[9px] uppercase tracking-wide text-faint">
                        not loaded
                      </span>
                    )}
                  </div>
                  <div className="mono mt-1 flex items-center gap-2 pl-3 text-2xs text-faint">
                    <span>{snapshot.createdAt.slice(0, 10)}</span>
                    <span>·</span>
                    <span>{snapshot.sourceCount} src</span>
                    <span>·</span>
                    <span>~{formatTokens(snapshot.estimatedTokens)} tok</span>
                  </div>
                  {snapshot.note && (
                    <div className="mt-1 pl-3 text-2xs text-faint">{snapshot.note}</div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="border-b border-border px-3 py-3">
        <SectionTitle
          title="Sources"
          count={sources.length}
          action={<MockTag label="SANITIZED" title="Fixture documents are synthetic and sanitized." />}
        />
        <div className="mono mt-1 flex items-center justify-between text-2xs text-faint">
          <span>
            {selectedSources.length}/{sources.length} selected
          </span>
          <span title="Local estimate of the raw file text. The prompt adds a header and line numbers to every source, so the model receives more tokens than this; the top bar shows that total.">
            ~{formatTokens(selectedTokens)} / {formatTokens(totalTokens)} raw text tok
          </span>
        </div>
        <ul className="mt-2 space-y-0.5">
          {sources.map((source) => {
            const excluded = excludedSourceIds.has(source.id);
            return (
              <li key={source.id}>
                <button
                  type="button"
                  aria-pressed={!excluded}
                  onClick={() => onToggleSource(source.id)}
                  title={`${source.relativePath} · ${excluded ? "excluded from context preview" : "included in context preview"}`}
                  className={`group flex w-full items-start gap-1.5 rounded-sm px-1 py-1 text-left transition-colors hover:bg-panel-2 ${
                    excluded ? "opacity-45" : ""
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-3 w-3 shrink-0 items-center justify-center rounded-[2px] border ${
                      excluded
                        ? "border-border-strong bg-transparent"
                        : "border-accent/60 bg-accent/20 text-accent"
                    }`}
                    aria-hidden
                  >
                    {!excluded && (
                      <svg viewBox="0 0 8 8" className="h-2 w-2" fill="none" stroke="currentColor" strokeWidth="1.4">
                        <path d="M1 4.2 3 6.2 7 1.8" />
                      </svg>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-2xs ${excluded ? "line-through" : "text-fg"}`}>
                      {source.relativePath.split("/").pop()}
                    </span>
                    <span className="mono mt-0.5 flex items-center gap-1.5 text-[10px] text-faint">
                      <span className="truncate">{source.kind}</span>
                      <span>·</span>
                      <span>{source.lineCount} L</span>
                      <span>·</span>
                      <span>{formatTokens(source.estimatedTokens ?? 0)}</span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-[10px] leading-relaxed text-faint">
          Selection is a local context preview. No request is sent from this
          panel.
        </p>
      </div>

      <div className="border-b border-border px-3 py-3">
        <SectionTitle title="Import" />
        <input
          ref={fileInput}
          type="file"
          multiple
          accept=".txt,.log,.md,.json,.yaml,.yml,.cfg,.conf,.csv,.xml,.ini"
          className="hidden"
          onChange={(event) => void handleFiles(event.target.files)}
        />
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-sm border border-dashed border-border-strong px-2 py-2 text-2xs text-muted transition-colors hover:border-accent hover:text-accent"
        >
          <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden>
            <path d="M6 8V2M3.4 4.2 6 1.6l2.6 2.6M2 9.5V10h8V9.5" />
          </svg>
          Choose text files
        </button>
        <p className="mt-1.5 text-[10px] leading-relaxed text-faint">
          Preview only. Files are read in this browser and never uploaded by
          this fixture UI.
        </p>
        {pendingImports.length > 0 && (
          <div className="mt-2 rounded-sm border border-border bg-panel-2/60 p-1.5">
            <div className="flex items-center justify-between">
              <span className="label">Pending preview</span>
              <button
                type="button"
                onClick={() => setPendingImports([])}
                className="text-2xs text-faint hover:text-fg"
              >
                Clear
              </button>
            </div>
            <ul className="mt-1 space-y-0.5">
              {pendingImports.map((entry, index) => (
                <li key={`${entry.name}-${index}`} className="flex items-center gap-1.5 text-[10px]">
                  <span className="truncate text-fg">{entry.name}</span>
                  <span className="mono ml-auto shrink-0 text-faint">
                    {formatBytes(entry.size)} · ~{formatInt(entry.tokens)} tok
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="mt-auto px-3 py-3">
        <div className="flex items-center gap-1.5">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              origin === "backend" ? "bg-observed" : "bg-inferred"
            }`}
            aria-hidden
          />
          <span className="text-2xs text-muted">
            {origin === "backend" ? "Backend connected" : "Backend offline · fixture fallback"}
          </span>
        </div>
        <div className="mono mt-1 break-all text-[10px] text-faint">{apiNote}</div>
        <div className="mt-2 flex items-center gap-1.5">
          <span className="chip border-border-strong text-faint">read-only</span>
          <span className="chip border-border-strong text-faint">no live calls</span>
        </div>
      </div>
    </aside>
  );
}

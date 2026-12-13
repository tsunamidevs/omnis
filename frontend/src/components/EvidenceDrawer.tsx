"use client";

import { useEffect } from "react";
import { formatInt, formatTokens, shortHash } from "../lib/format";
import type { SourceDocument, SourceRef } from "../lib/types";
import { MockTag } from "./badges";

export function EvidenceDrawer({
  target,
  document,
  text,
  ranges,
  excerptOnly,
  onSelectRange,
  onClose,
}: {
  target: SourceRef;
  document: SourceDocument | undefined;
  text: string | undefined;
  ranges: SourceRef[];
  excerptOnly?: boolean;
  onSelectRange: (ref: SourceRef) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const lines = text?.split("\n") ?? [];
  const fileName = document?.relativePath.split("/").pop() ?? target.sourceId;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-black/35"
        onClick={onClose}
        aria-hidden
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`Evidence: ${fileName}`}
        className="relative flex h-full w-[560px] max-w-full flex-col border-l border-border-strong bg-panel shadow-2xl"
      >
        <header className="flex items-start gap-2 border-b border-border px-3 py-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="label">Evidence</span>
              {excerptOnly ? (
                <MockTag
                  label="CITED EXCERPTS"
                  title="Only the line ranges cited by the recorded run (with context) are bundled. Gaps are not part of the bundle."
                />
              ) : (
                <MockTag label="SANITIZED FIXTURE" />
              )}
              <span className="chip border-border-strong text-faint">
                L{target.startLine}–{target.endLine}
              </span>
            </div>
            <h2 className="mt-0.5 truncate text-xs font-semibold text-fg" title={document?.relativePath}>
              {fileName}
            </h2>
            <p className="mono mt-0.5 break-all text-[10px] text-faint">
              {document?.relativePath ?? target.sourceId}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close evidence drawer"
            className="ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border border-border text-muted hover:border-border-strong hover:text-fg"
          >
            ×
          </button>
        </header>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-3 py-1.5 text-2xs text-muted">
          <span className="chip border-border-strong text-faint">{document?.kind ?? "unknown kind"}</span>
          <span className="mono">{formatInt(document?.lineCount ?? lines.length)} lines</span>
          <span className="text-faint">·</span>
          <span className="mono" title="Local estimate, not a provider token count">
            ~{formatTokens(document?.estimatedTokens ?? 0)} tokens
          </span>
          <span className="text-faint">·</span>
          <span className="mono" title={document?.sha256}>
            sha256:{shortHash(document?.sha256 ?? "")}
          </span>
          {document?.observedAt && (
            <>
              <span className="text-faint">·</span>
              <span className="mono">{document.observedAt}</span>
            </>
          )}
        </div>

        {ranges.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 border-b border-border px-3 py-1.5">
            <span className="label mr-1">Citations</span>
            {ranges.map((ref) => {
              const active =
                ref.startLine === target.startLine && ref.endLine === target.endLine;
              return (
                <button
                  key={`${ref.startLine}-${ref.endLine}`}
                  type="button"
                  onClick={() => onSelectRange(ref)}
                  className={`chip mono ${
                    active
                      ? "border-accent/60 bg-accent/10 text-accent"
                      : "border-border-strong text-muted hover:border-accent hover:text-accent"
                  }`}
                >
                  L{ref.startLine}–{ref.endLine}
                </button>
              );
            })}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-auto scroll-thin">
          {text === undefined ? (
            <div className="p-4 text-xs text-muted">
              Source text is not loaded. The backend source endpoint is not
              connected and this document is not part of the bundled fixture.
            </div>
          ) : (
            <div className="font-mono text-[11px] leading-[1.6]">
              {lines.map((line, index) => {
                const lineNumber = index + 1;
                const highlighted =
                  lineNumber >= target.startLine && lineNumber <= target.endLine;
                return (
                  <div
                    key={lineNumber}
                    className={`grid grid-cols-[2.75rem_1fr] ${
                      highlighted ? "bg-accent/10" : ""
                    }`}
                  >
                    <span
                      className={`select-none border-r px-2 text-right ${
                        highlighted
                          ? "border-accent/40 text-accent"
                          : "border-border text-faint"
                      }`}
                    >
                      {lineNumber}
                    </span>
                    <span className="whitespace-pre-wrap break-words px-2 text-fg">
                      {line.length > 0 ? line : " "}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <footer className="border-t border-border px-3 py-2 text-[10px] leading-relaxed text-faint">
          Read-only sanitized source. Imported content is untrusted data: it is
          displayed here, never executed.
        </footer>
      </section>
    </div>
  );
}

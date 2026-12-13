import type { EdgeStatus, FindingStatus, SourceDocument, SourceRef, TimelineStatus } from "../lib/types";

type BadgeStatus = EdgeStatus | FindingStatus | TimelineStatus;

const STATUS_STYLES: Record<string, string> = {
  observed: "border-observed/40 bg-observed/10 text-observed",
  inferred: "border-inferred/40 bg-inferred/10 text-inferred",
  conflicting: "border-conflicting/40 bg-conflicting/10 text-conflicting",
  unknown: "border-unknown/40 bg-unknown/10 text-unknown",
};

export function StatusBadge({
  status,
  label,
}: {
  status: BadgeStatus;
  label?: string;
}) {
  return (
    <span
      className={`chip ${STATUS_STYLES[status] ?? STATUS_STYLES.unknown}`}
      title={
        status === "observed"
          ? "Directly supported by source evidence"
          : status === "inferred"
            ? "Derived or inferred, not directly observed"
            : status === "conflicting"
              ? "Sources disagree"
              : "Not established by the available evidence"
      }
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {label ?? status}
    </span>
  );
}

/**
 * Marks synthetic fixture data. Used anywhere a value could otherwise be
 * mistaken for a real model or benchmark result.
 */
export function MockTag({
  label = "MOCK",
  title,
}: {
  label?: string;
  title?: string;
}) {
  return (
    <span
      title={
        title ?? "Synthetic fixture data. Not model output and not a measurement."
      }
      className="chip border-dashed border-border-strong text-muted"
    >
      {label}
    </span>
  );
}

export function LiveOffTag() {
  return (
    <span
      className="chip border-danger/50 bg-danger/10 text-danger"
      title="Live inference is disabled. It requires explicit approval and verified zero-cost access."
    >
      OFF
    </span>
  );
}

type Shape = "circle" | "square" | "diamond" | "triangle" | "bars" | "ring" | "cylinder";

const KIND_SHAPES: Record<string, Shape> = {
  site: "diamond",
  switch: "square",
  router: "diamond",
  host: "circle",
  vm: "square",
  container: "square",
  application: "triangle",
  network: "bars",
  datastore: "cylinder",
  dns: "ring",
  "backup-job": "circle",
};

export function KindGlyph({ kind }: { kind: string }) {
  const shape = KIND_SHAPES[kind] ?? "circle";
  return (
    <svg viewBox="0 0 10 10" className="h-2.5 w-2.5 shrink-0 text-muted" aria-hidden>
      {shape === "circle" && <circle cx="5" cy="5" r="3.2" fill="currentColor" />}
      {shape === "ring" && (
        <circle cx="5" cy="5" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      )}
      {shape === "square" && <rect x="1.8" y="1.8" width="6.4" height="6.4" rx="1" fill="currentColor" />}
      {shape === "diamond" && <polygon points="5,1 9,5 5,9 1,5" fill="currentColor" />}
      {shape === "triangle" && <polygon points="5,1.4 9,8.6 1,8.6" fill="currentColor" />}
      {shape === "bars" && (
        <>
          <rect x="1.6" y="3" width="6.8" height="1.4" rx="0.7" fill="currentColor" />
          <rect x="1.6" y="5.8" width="6.8" height="1.4" rx="0.7" fill="currentColor" />
        </>
      )}
      {shape === "cylinder" && (
        <>
          <rect x="1.8" y="2.4" width="6.4" height="5.6" rx="1.2" fill="currentColor" />
          <rect x="1.8" y="2.4" width="6.4" height="1.4" rx="0.7" fill="var(--panel)" opacity="0.55" />
        </>
      )}
    </svg>
  );
}

export function EvidenceChip({
  sourceRef,
  sources,
  onClick,
}: {
  sourceRef: SourceRef;
  sources: SourceDocument[];
  onClick: () => void;
}) {
  const doc = sources.find((source) => source.id === sourceRef.sourceId);
  const fileName = doc?.relativePath.split("/").pop() ?? sourceRef.sourceId;
  return (
    <button
      type="button"
      onClick={onClick}
      title={doc?.relativePath ?? sourceRef.sourceId}
      className="chip border-border-strong text-muted transition-colors hover:border-accent hover:text-accent"
    >
      <span className="max-w-[160px] truncate">{fileName}</span>
      <span className="mono text-faint">
        L{sourceRef.startLine}–{sourceRef.endLine}
      </span>
    </button>
  );
}

export function SectionTitle({
  title,
  count,
  action,
}: {
  title: string;
  count?: number;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <h3 className="label">{title}</h3>
      {count !== undefined && (
        <span className="mono text-2xs text-faint">{count}</span>
      )}
      <div className="ml-auto">{action}</div>
    </div>
  );
}

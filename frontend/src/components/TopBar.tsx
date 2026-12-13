import { formatDate, formatTokens } from "../lib/format";
import type { AnalysisMode, ContextUsage, DataOrigin, Snapshot } from "../lib/types";
import { ContextMeter } from "./ContextMeter";
import { MockTag } from "./badges";
import { ThemeToggle } from "./ThemeToggle";

const MODES: {
  id: AnalysisMode;
  label: string;
  title: string;
  disabled?: boolean;
}[] = [
  {
    id: "mock",
    label: "Mock",
    title: "Deterministic local fixtures. No model call is made.",
  },
  {
    id: "recorded",
    label: "Recorded",
    title:
      "Replay a saved response matched to its original corpus and question. The bundled data is synthetic.",
  },
  {
    id: "live",
    label: "Live",
    title:
      "Disabled. Live inference requires explicit owner approval and verified zero-cost access.",
    disabled: true,
  },
];

export function TopBar({
  snapshot,
  mode,
  onModeChange,
  usage,
  origin,
}: {
  snapshot: Snapshot;
  mode: AnalysisMode;
  onModeChange: (mode: AnalysisMode) => void;
  usage: ContextUsage;
  origin: DataOrigin;
}) {
  return (
    <header className="flex min-h-12 flex-wrap items-center gap-x-5 gap-y-2 border-b border-border bg-panel px-3 py-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <span className="label">Snapshot</span>
        <span className="truncate text-xs font-medium text-fg">
          {snapshot.label}
        </span>
        <span className="mono shrink-0 text-2xs text-faint">
          {formatDate(snapshot.createdAt)}
        </span>
        <span className="mono hidden shrink-0 text-2xs text-faint xl:inline">
          · {snapshot.sourceCount} src · ~{formatTokens(snapshot.estimatedTokens)} tok
        </span>
      </div>

      <div className="flex items-center gap-2">
        <span className="label">Mode</span>
        <div
          role="group"
          aria-label="Analysis mode"
          className="flex items-center rounded-sm border border-border"
        >
          {MODES.map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.title}
                aria-pressed={active}
                disabled={item.disabled}
                onClick={() => onModeChange(item.id)}
                className={`flex items-center gap-1 border-r border-border px-2 py-1 text-2xs font-medium last:border-r-0 ${
                  active
                    ? "bg-panel-2 text-fg"
                    : item.disabled
                      ? "cursor-not-allowed text-faint"
                      : "text-muted hover:bg-panel-2 hover:text-fg"
                }`}
              >
                {item.label}
                {item.id === "live" && (
                  <span className="rounded-sm border border-danger/50 px-1 text-[9px] font-semibold leading-3 text-danger">
                    OFF
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="ml-auto flex items-center gap-3">
        <ContextMeter usage={usage} mode={mode} />
        {mode === "recorded" ? (
          <span
            className="chip border-inferred/40 bg-inferred/10 text-inferred"
            title="Genuine saved model responses replayed from the committed bundle. No model call is made."
          >
            RECORDED REPLAY
          </span>
        ) : origin === "fixture" ? (
          <MockTag
            label="FIXTURE DATA"
            title="No backend is connected. All values come from bundled synthetic fixtures."
          />
        ) : (
          <span className="chip border-observed/40 bg-observed/10 text-observed">
            BACKEND
          </span>
        )}
        <ThemeToggle />
      </div>
    </header>
  );
}

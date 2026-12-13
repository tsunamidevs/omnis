import { formatInt, formatTokens } from "../lib/format";
import type { AnalysisMode, ContextUsage } from "../lib/types";
import { MockTag } from "./badges";

/**
 * Shows the local estimate always, and the provider-reported number only when
 * one exists. The two are never merged into a single unlabelled value.
 */
export function ContextMeter({
  usage,
  mode,
}: {
  usage: ContextUsage;
  mode: AnalysisMode;
}) {
  const reported =
    mode === "mock" ? null : (usage.providerReportedInputTokens ?? null);
  const reportedOutput =
    mode === "mock" ? null : (usage.providerReportedOutputTokens ?? null);
  const estimatedPct = Math.min(
    100,
    Math.max(1.5, (usage.estimatedTokens / usage.contextLimit) * 100),
  );
  const reportedPct = reported
    ? Math.min(100, Math.max(1.5, (reported / usage.contextLimit) * 100))
    : 0;

  return (
    <div className="w-[224px] shrink-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="label">Context</span>
        <span className="mono text-2xs text-muted" title={`${formatInt(usage.estimatedTokens)} estimated tokens of a ${formatInt(usage.contextLimit)} token window`}>
          {formatTokens(usage.estimatedTokens)}
          <span className="text-faint"> / {formatTokens(usage.contextLimit)}</span>
        </span>
      </div>
      <div
        className="relative mt-1 h-1.5 overflow-hidden border border-border bg-panel-2"
        role="img"
        aria-label={`Context usage: ${formatInt(usage.estimatedTokens)} estimated tokens${reported ? `, ${formatInt(reported)} provider-reported` : ", no provider-reported value"}`}
      >
        <div
          className="hatch absolute inset-y-0 left-0"
          style={{ width: `${estimatedPct}%` }}
        />
        {reported !== null && (
          <div
            className="absolute inset-y-0 left-0 bg-accent"
            style={{ width: `${reportedPct}%` }}
          />
        )}
      </div>
      <div className="mt-1 flex items-center gap-1.5 text-2xs text-muted">
        <span className="inline-flex items-center gap-1">
          <span className="hatch inline-block h-2 w-2 border border-border" aria-hidden />
          estimated
        </span>
        <span className="text-faint">·</span>
        {reported !== null ? (
          <span className="inline-flex min-w-0 items-center gap-1">
            <span className="inline-block h-2 w-2 bg-accent" aria-hidden />
            <span className="truncate">
              provider <span className="mono">{formatTokens(reported)}</span>
              {reportedOutput !== null && (
                <span className="text-faint"> +{formatTokens(reportedOutput)} out</span>
              )}
            </span>
            {usage.providerReportedOrigin === "fixture" && (
              <MockTag label="FIXTURE" title="Provider usage numbers come from a bundled fixture, not a live response." />
            )}
          </span>
        ) : (
          <span className="truncate" title={mode === "mock" ? "Mock mode has no provider response." : "No provider usage was returned."}>
            provider: not reported
          </span>
        )}
      </div>
    </div>
  );
}

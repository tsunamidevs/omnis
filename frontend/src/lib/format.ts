export function formatInt(value: number): string {
  return value.toLocaleString("en-US");
}

/** Rough local estimate. Never presented as a provider token count. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function formatTokens(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value >= 1_000_000) {
    const scaled = value / 1_000_000;
    return `${scaled >= 10 ? scaled.toFixed(1) : scaled.toFixed(2)}M`;
  }
  if (value >= 1_000) {
    const scaled = value / 1_000;
    return `${scaled >= 100 ? scaled.toFixed(0) : scaled.toFixed(1)}k`;
  }
  return `${value}`;
}

export function formatPercent(value?: number | null): string {
  if (value === undefined || value === null) return "—";
  return `${Math.round(value * 100)}%`;
}

export function formatLatency(ms?: number | null): string {
  if (ms === undefined || ms === null) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${ms}ms`;
}

/** Timestamps in the fixtures are UTC (`Z`). */
export function formatClock(iso: string): string {
  return `${iso.slice(11, 19)}Z`;
}

export function formatDate(iso: string): string {
  return iso.slice(0, 10);
}

export function shortHash(hash: string): string {
  return hash.slice(0, 12);
}

export function titleCase(value: string): string {
  return value
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

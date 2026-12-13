import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Page from "../app/page";

vi.mock("../lib/api", () => ({
  API_BASE: "http://127.0.0.1:8000",
  STATIC_SITE: false,
  loadWorkspaceBundle: vi.fn(async () => ({
    bundle: (await import("../lib/mock")).loadFixtureBundle(),
    origin: "fixture",
    note: "Bundled fixture (test).",
    backendReachable: false,
  })),
  fetchSourcePayload: vi.fn(async (_sourceId: string, fallback: unknown) => fallback),
  submitQuestion: vi.fn(async () => null),
}));

async function renderPage() {
  render(<Page />);
  await screen.findByText(/Bundled fixture \(test\)/);
}

afterEach(() => {
  document.documentElement.dataset.theme = "dark";
});

describe("workspace views", () => {
  it("switches to the what-if view and computes impact from the fixture graph", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("tab", { name: "What-if" }));

    expect(screen.getByText("What-if impact")).toBeInTheDocument();
    expect(screen.getByText("Direct dependents")).toBeInTheDocument();
    expect(screen.getByText("Candidate alt. paths")).toBeInTheDocument();
    expect(screen.getByText(/No changes are applied/)).toBeInTheDocument();
    expect(
      screen.getByText(/not a packet simulator or a guarantee/),
    ).toBeInTheDocument();
  });

  it("switches to the benchmark view and marks unrun cells", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("tab", { name: "Benchmark" }));

    expect(screen.getByText("Paired results · accuracy")).toBeInTheDocument();
    expect(screen.getAllByText("unrun").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/never shown as zero/i).length).toBeGreaterThan(0);
  });

  it("opens the evidence drawer from a citation", async () => {
    await renderPage();
    const citations = screen.getAllByTitle("logs/backup-agent-2026-12-11.log");
    fireEvent.click(citations[0]);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText(/stale file handle/)).toBeInTheDocument();
    expect(within(dialog).getAllByText("L5–8").length).toBeGreaterThan(0);
  });

  it("keeps live mode disabled and toggles the theme", async () => {
    await renderPage();
    const live = screen.getByRole("button", { name: /Live/ });
    expect(live).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Switch to light theme/ }));
    expect(document.documentElement.dataset.theme).toBe("light");
  });
});

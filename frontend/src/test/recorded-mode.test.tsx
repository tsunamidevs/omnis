import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Page from "../app/page";

vi.mock("../lib/api", () => ({
  API_BASE: "http://127.0.0.1:8000",
  STATIC_SITE: false,
  loadWorkspaceBundle: vi.fn(async () => {
    const { loadFixtureBundle } = await import("../lib/mock");
    const { recordedBundleRaw } = await import("./recorded-bundle");
    return {
      bundle: loadFixtureBundle(),
      origin: "fixture",
      note: "Recorded bundle loaded (test).",
      backendReachable: false,
      recorded: recordedBundleRaw,
    };
  }),
  fetchSourcePayload: vi.fn(async (_sourceId: string, fallback: unknown) => fallback),
  submitQuestion: vi.fn(async () => null),
}));

describe("recorded mode", () => {
  it("defaults to recorded and shows the real graph instead of the mock fixture", async () => {
    render(<Page />);

    expect(await screen.findByText("RECORDED REPLAY")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Recorded" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByDisplayValue("Why did verification stop?")).toBeInTheDocument();
    // The recorded graph has one node, not the Ridgepoint fixture graph.
    expect(screen.getByText("1 nodes")).toBeInTheDocument();
  });

  it("compares full and retrieval answers and opens a cited excerpt", async () => {
    render(<Page />);
    await screen.findByText("RECORDED REPLAY");

    fireEvent.click(screen.getByRole("tab", { name: "Compare" }));

    expect(screen.getByRole("button", { name: "Cross-system service interruption" })).toBeInTheDocument();
    expect(screen.getByText("Full context")).toBeInTheDocument();
    expect(screen.getByText("Retrieval baseline")).toBeInTheDocument();
    expect(screen.getAllByText("prompt tokens").length).toBeGreaterThan(0);
    expect(screen.getByText("1.2s")).toBeInTheDocument();

    const citations = screen.getAllByTitle("00/operations/bracken-001.cfg");
    fireEvent.click(citations[0]);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/remove 176/)).toBeInTheDocument();
    expect(within(dialog).getByText("CITED EXCERPTS")).toBeInTheDocument();
  });

  it("drives the benchmark view from the saved reports", async () => {
    render(<Page />);
    await screen.findByText("RECORDED REPLAY");

    fireEvent.click(screen.getByRole("tab", { name: "Benchmark" }));
    expect(screen.getByText("RECORDED RESULTS")).toBeInTheDocument();
    expect(screen.getByText("Paired results · accuracy")).toBeInTheDocument();
    expect(screen.getAllByText("unrun").length).toBeGreaterThan(0);
  });
});

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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

describe("main page", () => {
  it("renders the dashboard chrome", () => {
    render(<Page />);

    expect(screen.getByText("OMNIS")).toBeInTheDocument();
    expect(
      screen.getByRole("group", { name: /analysis mode/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByDisplayValue(/Why did the nightly backup/),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/MOCK/i).length).toBeGreaterThan(0);
    expect(screen.getByRole("tablist", { name: /workspace views/i })).toBeInTheDocument();
  });

  it("offers the three workspace views", () => {
    render(<Page />);
    expect(screen.getByRole("tab", { name: "Graph" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "What-if" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Benchmark" })).toBeInTheDocument();
  });
});

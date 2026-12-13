import { describe, expect, it } from "vitest";
import { buildImpact } from "./impact";
import { loadFixtureBundle } from "./mock";

const analysis = loadFixtureBundle().analysis;

describe("buildImpact", () => {
  it("traverses edges in the inverse direction", () => {
    const impact = buildImpact(analysis, "sw-core-02");
    expect(impact.directNodeIds).toEqual(
      expect.arrayContaining(["pve-01", "pbs-01", "nas-01"]),
    );
    expect(impact.indirectNodeIds).toEqual(
      expect.arrayContaining([
        "ct-backup-agent",
        "backup-job-nightly",
        "app-payments",
      ]),
    );
    expect(impact.depthByNodeId["ct-backup-agent"]).toBeGreaterThan(1);
  });

  it("does not propagate structural member_of edges", () => {
    const impact = buildImpact(analysis, "sw-core-02");
    expect(impact.directNodeIds).not.toContain("vlan-120");
    expect(impact.indirectNodeIds).not.toContain("vlan-120");
  });

  it("reports a candidate alternate path without claiming redundancy", () => {
    const impact = buildImpact(analysis, "sw-core-02");
    expect(impact.alternatePaths).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ nodeId: "nas-01", viaNodeId: "sw-core-01" }),
      ]),
    );
    expect(impact.unknowns.join(" ")).toMatch(/alternate paths are structural/i);
  });

  it("records conflicting and inferred edges as unknowns", () => {
    const impact = buildImpact(analysis, "sw-core-02");
    expect(impact.unknowns.join(" ")).toMatch(/Evidence conflicts/);
    expect(impact.unknowns.join(" ")).toMatch(/inferred/);
  });

  it("returns no dependents for a leaf job", () => {
    const impact = buildImpact(analysis, "restore-verify");
    expect(impact.directNodeIds).toEqual([]);
    expect(impact.indirectNodeIds).toEqual([]);
    expect(impact.alternatePaths).toEqual([]);
  });
});

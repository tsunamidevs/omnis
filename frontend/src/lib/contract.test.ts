import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Checks the shared contract examples when they are present in the repository.
 * The frontend keeps a richer demo bundle, but its types must stay compatible
 * with the published contract.
 */
function readJsonIfPresent(relativePath: string): Record<string, unknown> | null {
  const filePath = path.resolve(process.cwd(), "..", relativePath);
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as Record<string, unknown>;
}

const analysis = readJsonIfPresent("fixtures/mock/example-analysis.json");
const schema = readJsonIfPresent(
  "backend/app/schemas/analysis_result.schema.json",
);

describe("shared contract", () => {
  it.skipIf(!analysis)(
    "the shared analysis fixture matches the frontend AnalysisResult shape",
    () => {
      const data = analysis as Record<string, unknown>;
      expect(data.schemaVersion).toBe("1.0");
      for (const key of [
        "nodes",
        "edges",
        "snapshotIds",
        "summary",
        "findings",
        "alternatives",
        "missingEvidence",
      ]) {
        expect(data).toHaveProperty(key);
      }
      const nodes = data.nodes as Record<string, unknown>[];
      const edges = data.edges as Record<string, unknown>[];
      for (const node of nodes) {
        expect(typeof node.id).toBe("string");
        expect(typeof node.kind).toBe("string");
        expect(Array.isArray(node.evidence)).toBe(true);
      }
      for (const edge of edges) {
        expect(["observed", "inferred", "conflicting"]).toContain(edge.status);
        expect(typeof edge.from).toBe("string");
        expect(typeof edge.to).toBe("string");
      }
    },
  );

  it.skipIf(!schema)(
    "frontend status values are present in the published JSON schema",
    () => {
      const data = schema as {
        properties: Record<string, { const?: unknown }>;
        $defs: Record<string, { properties: Record<string, { enum?: unknown }> }>;
      };
      expect(data.properties.schemaVersion.const).toBe("1.0");
      expect(data.$defs.InfraEdge.properties.status.enum).toEqual([
        "observed",
        "inferred",
        "conflicting",
      ]);
      expect(data.$defs.Finding.properties.status.enum).toEqual([
        "observed",
        "inferred",
        "unknown",
      ]);
    },
  );
});

/**
 * Validates the bundled mock fixtures: every citation points at a real source
 * and a valid line range, every edge endpoint exists, and every referenced node
 * or edge id resolves. Run with `npm run check:fixtures`.
 */
import fs from "node:fs";

const base = new URL("../mock/", import.meta.url);
const read = (file) => JSON.parse(fs.readFileSync(new URL(file, base), "utf8"));

const sources = read("example-sources.json");
const graph = read("example-graph.json");
const analysis = read("example-analysis.json");
const workspace = read("example-workspace.json");
const benchmark = read("example-benchmark.json");

const errors = [];
const sourceIds = new Set(sources.documents.map((doc) => doc.id));
const lineCounts = new Map(
  sources.documents.map((doc) => [doc.id, sources.texts[doc.id]?.length ?? 0]),
);
const nodeIds = new Set(graph.nodes.map((node) => node.id));
const edgeIds = new Set(graph.edges.map((edge) => edge.id));

function checkRef(ref, where) {
  if (!sourceIds.has(ref.sourceId)) {
    errors.push(`${where}: unknown source id ${ref.sourceId}`);
    return;
  }
  const lines = lineCounts.get(ref.sourceId);
  if (
    !Number.isInteger(ref.startLine) ||
    !Number.isInteger(ref.endLine) ||
    ref.startLine < 1 ||
    ref.endLine < ref.startLine ||
    ref.endLine > lines
  ) {
    errors.push(
      `${where}: invalid range ${ref.sourceId} ${ref.startLine}-${ref.endLine} (source has ${lines} lines)`,
    );
  }
}

function checkNodeId(id, where) {
  if (!nodeIds.has(id)) errors.push(`${where}: unknown node id ${id}`);
}

function checkEdgeId(id, where) {
  if (!edgeIds.has(id)) errors.push(`${where}: unknown edge id ${id}`);
}

graph.nodes.forEach((node) => {
  node.evidence.forEach((ref) => checkRef(ref, `node ${node.id}`));
});
graph.edges.forEach((edge) => {
  edge.evidence.forEach((ref) => checkRef(ref, `edge ${edge.id}`));
  checkNodeId(edge.from, `edge ${edge.id} from`);
  checkNodeId(edge.to, `edge ${edge.id} to`);
  if (!["observed", "inferred", "conflicting"].includes(edge.status)) {
    errors.push(`edge ${edge.id}: invalid status ${edge.status}`);
  }
  if (
    (edge.status === "observed" || edge.status === "conflicting") &&
    edge.evidence.length === 0
  ) {
    errors.push(`edge ${edge.id}: ${edge.status} edge needs evidence`);
  }
});
analysis.findings.forEach((finding) => {
  finding.evidence.forEach((ref) => checkRef(ref, `finding ${finding.id}`));
  finding.affectedNodeIds.forEach((id) => checkNodeId(id, `finding ${finding.id}`));
  if (finding.status === "observed" && finding.evidence.length === 0) {
    errors.push(`finding ${finding.id}: observed finding needs evidence`);
  }
});
if (analysis.schemaVersion !== "1.0") {
  errors.push(`analysis schemaVersion must be 1.0, got ${analysis.schemaVersion}`);
}
workspace.timeline.forEach((event) => {
  event.evidence.forEach((ref) => checkRef(ref, `timeline ${event.id}`));
  event.nodeIds.forEach((id) => checkNodeId(id, `timeline ${event.id}`));
});
workspace.dependencyPaths.forEach((path) => {
  path.nodeIds.forEach((id) => checkNodeId(id, `path ${path.id}`));
  path.edgeIds.forEach((id) => checkEdgeId(id, `path ${path.id}`));
});

const modes = new Set(benchmark.modes.map((mode) => mode.id));
benchmark.cases.forEach((benchmarkCase) => {
  for (const modeId of Object.keys(benchmarkCase.modes)) {
    if (!modes.has(modeId)) {
      errors.push(`benchmark ${benchmarkCase.id}: unknown mode ${modeId}`);
    }
  }
});

if (errors.length > 0) {
  console.error(`Fixture validation failed (${errors.length}):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log(
  `Fixtures ok: ${graph.nodes.length} nodes, ${graph.edges.length} edges, ` +
    `${analysis.findings.length} findings, ${sources.documents.length} sources, ` +
    `${benchmark.cases.length} benchmark cases.`,
);

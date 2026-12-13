import type {
  AnalysisResult,
  ImpactAlternatePath,
  ImpactResult,
  InfraEdge,
} from "./types";

/**
 * Edges that describe containment rather than a runtime dependency. A VLAN
 * being a member of a switch does not mean the VLAN fails when the switch
 * fails, so these are not propagated.
 */
const NON_PROPAGATING = new Set(["member_of"]);

/** Node kinds that can plausibly carry an alternate infrastructure path. */
const ALTERNATE_TARGET_KINDS = new Set(["switch", "router", "host", "datastore"]);

/**
 * Deterministic estimate of what depends on a node, following the inverse of
 * the typed edges (`depends_on` points from dependent to prerequisite).
 *
 * This is a graph traversal, not a packet simulator. Physical links
 * (`connected_to`) are treated as possible dependencies and are surfaced as an
 * explicit unknown rather than as proof of an outage.
 */
export function buildImpact(
  analysis: AnalysisResult,
  rootNodeId: string,
): ImpactResult {
  const nodes = new Map(analysis.nodes.map((node) => [node.id, node]));
  const incoming = new Map<string, InfraEdge[]>();
  for (const edge of analysis.edges) {
    if (NON_PROPAGATING.has(edge.kind)) continue;
    const list = incoming.get(edge.to) ?? [];
    list.push(edge);
    incoming.set(edge.to, list);
  }

  const depth = new Map<string, number>([[rootNodeId, 0]]);
  const queue: string[] = [rootNodeId];
  const traversedEdgeIds: string[] = [];

  while (queue.length > 0) {
    const current = queue.shift() as string;
    const currentDepth = depth.get(current) ?? 0;
    for (const edge of incoming.get(current) ?? []) {
      traversedEdgeIds.push(edge.id);
      if (depth.has(edge.from)) continue;
      depth.set(edge.from, currentDepth + 1);
      queue.push(edge.from);
    }
  }

  const directNodeIds: string[] = [];
  const indirectNodeIds: string[] = [];
  for (const [id, d] of depth.entries()) {
    if (id === rootNodeId) continue;
    if (d === 1) directNodeIds.push(id);
    else indirectNodeIds.push(id);
  }

  const affected = new Set([rootNodeId, ...directNodeIds, ...indirectNodeIds]);

  const alternatePaths: ImpactAlternatePath[] = [];
  const seenAlternate = new Set<string>();
  for (const nodeId of [...directNodeIds, ...indirectNodeIds]) {
    if (seenAlternate.has(nodeId)) continue;
    for (const edge of analysis.edges) {
      if (edge.from !== nodeId || affected.has(edge.to)) continue;
      const target = nodes.get(edge.to);
      if (!target || !ALTERNATE_TARGET_KINDS.has(target.kind)) continue;
      seenAlternate.add(nodeId);
      alternatePaths.push({
        nodeId,
        viaNodeId: edge.to,
        edgeId: edge.id,
      });
      break;
    }
  }

  const traversed = analysis.edges.filter((edge) =>
    traversedEdgeIds.includes(edge.id),
  );
  const unknownSet = new Set<string>();
  for (const edge of traversed) {
    if (edge.status === "inferred") {
      unknownSet.add(
        `${edge.from} → ${edge.to} (${edge.kind}) is inferred, not observed.`,
      );
    }
    if (edge.status === "conflicting") {
      unknownSet.add(
        `Evidence conflicts for ${edge.from} → ${edge.to} (${edge.kind}).`,
      );
    }
  }
  if (traversed.some((edge) => edge.kind === "connected_to")) {
    unknownSet.add(
      "Physical links are treated as possible dependencies; a link alone does not prove a service outage.",
    );
  }
  if (alternatePaths.length > 0) {
    unknownSet.add(
      "Candidate alternate paths are structural only; confirm they carry the same service and VLAN.",
    );
  }
  const nodeWithoutEvidence = [...affected].filter((id) => {
    const node = nodes.get(id);
    return node && node.evidence.length === 0 && id !== rootNodeId;
  });
  if (nodeWithoutEvidence.length > 0) {
    unknownSet.add(
      `${nodeWithoutEvidence.length} affected node(s) have no direct source evidence in this snapshot.`,
    );
  }

  return {
    rootNodeId,
    directNodeIds,
    indirectNodeIds,
    depthByNodeId: Object.fromEntries(depth.entries()),
    alternatePaths,
    unknowns: [...unknownSet],
    traversedEdgeIds: [...new Set(traversedEdgeIds)],
  };
}

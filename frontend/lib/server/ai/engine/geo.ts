import campusData from "../data/campus.json";

export interface CampusNode {
  id: string;
  name: string;
  building: string;
  lat: number;
  lng: number;
  x: number;
  y: number;
  edges: Array<{ to: string; meters: number }>;
}

const adjacencyMap = new Map<string, Array<{ to: string; meters: number }>>();
for (const node of campusData.nodes as CampusNode[]) {
  if (!adjacencyMap.has(node.id)) adjacencyMap.set(node.id, []);
  for (const edge of node.edges || []) {
    adjacencyMap.get(node.id)!.push({ to: edge.to, meters: Number(edge.meters) });
    if (!adjacencyMap.has(edge.to)) adjacencyMap.set(edge.to, []);
    adjacencyMap.get(edge.to)!.push({ to: node.id, meters: Number(edge.meters) });
  }
}

const distanceCache = new Map<string, number | null>();

export function getCampusData() {
  return campusData;
}

/** Memoized Dijkstra shortest walking distance in meters between two campus nodes. */
export function shortestWalkingDistance(nodeA: string, nodeB: string): number | null {
  if (!nodeA || !nodeB) return null;
  if (nodeA === nodeB) return 0;

  const key = nodeA < nodeB ? `${nodeA}::${nodeB}` : `${nodeB}::${nodeA}`;
  if (distanceCache.has(key)) return distanceCache.get(key) ?? null;

  if (!adjacencyMap.has(nodeA) || !adjacencyMap.has(nodeB)) {
    distanceCache.set(key, null);
    return null;
  }

  const dist = new Map<string, number>([[nodeA, 0]]);
  const queue: Array<[number, string]> = [[0, nodeA]];

  while (queue.length > 0) {
    queue.sort((a, b) => a[0] - b[0]);
    const [d, curr] = queue.shift()!;
    if (curr === nodeB) {
      distanceCache.set(key, d);
      return d;
    }
    if (d > (dist.get(curr) ?? Infinity)) continue;
    for (const edge of adjacencyMap.get(curr) || []) {
      const nd = d + edge.meters;
      if (nd < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, nd);
        queue.push([nd, edge.to]);
      }
    }
  }

  distanceCache.set(key, null);
  return null;
}

/** Laplace-smoothed historical hotspot prior P(category found at locationNode). */
export function getPriorProbability(category: string, locationNode: string): number {
  const priors = (campusData.priors || {}) as Record<string, Record<string, number>>;
  const catMap = priors[category.toLowerCase()] || priors.other || {};
  const raw = Number(catMap[locationNode] ?? 0.45);
  return Number((0.85 * raw + 0.15 * 0.5).toFixed(4));
}

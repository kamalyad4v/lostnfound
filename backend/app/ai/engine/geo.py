import heapq
import json
import math
from pathlib import Path
from typing import Any

CAMPUS_PATH = Path(__file__).resolve().parent.parent.parent / "campus.json"


def _load_campus() -> dict[str, Any]:
    return json.loads(CAMPUS_PATH.read_text(encoding="utf-8"))


def shortest_walking_distance(node_a: str, node_b: str) -> float | None:
    """Compute shortest walking distance in meters between two campus nodes via Dijkstra."""
    if not node_a or not node_b:
        return None
    if node_a == node_b:
        return 0.0

    data = _load_campus()
    adj: dict[str, list[tuple[str, float]]] = {}
    for node in data.get("nodes", []):
        nid = node["id"]
        adj.setdefault(nid, [])
        for edge in node.get("edges", []):
            adj[nid].append((edge["to"], float(edge["meters"])))
            adj.setdefault(edge["to"], []).append((nid, float(edge["meters"])))

    if node_a not in adj or node_b not in adj:
        return None

    dist: dict[str, float] = {node_a: 0.0}
    pq: list[tuple[float, str]] = [(0.0, node_a)]
    while pq:
        d, curr = heapq.heappop(pq)
        if curr == node_b:
            return d
        if d > dist.get(curr, math.inf):
            continue
        for nxt, weight in adj.get(curr, []):
            nd = d + weight
            if nd < dist.get(nxt, math.inf):
                dist[nxt] = nd
                heapq.heappush(pq, (nd, nxt))
    return None


def get_prior_probability(category: str, location_node: str) -> float:
    """Return smoothed historical hotspot prior P(category found at location_node)."""
    data = _load_campus()
    priors = data.get("priors", {})
    cat_map = priors.get(category.lower(), priors.get("other", {}))
    raw = float(cat_map.get(location_node, 0.45))
    # Laplace smoothing toward baseline 0.50
    return round(0.85 * raw + 0.15 * 0.50, 4)

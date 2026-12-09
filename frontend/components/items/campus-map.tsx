"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import type { CampusData } from "@/lib/types";

export function CampusMap({
  primaryNode,
  secondaryNode,
  primaryLabel = "Reported",
  secondaryLabel = "Matched",
}: {
  primaryNode: string;
  secondaryNode?: string | null;
  primaryLabel?: string;
  secondaryLabel?: string;
}) {
  const { data: campus } = useQuery<CampusData>({
    queryKey: ["campus"],
    queryFn: () => apiFetch<CampusData>("/campus"),
    staleTime: 600_000,
  });

  if (!campus) {
    return <div className="h-56 w-full animate-pulse rounded-2xl bg-[var(--border)]/50" />;
  }

  const nodeMap = new Map(campus.nodes.map((n) => [n.id, n]));
  const pNode = nodeMap.get(primaryNode);
  const sNode = secondaryNode ? nodeMap.get(secondaryNode) : undefined;

  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3">
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-bold text-[var(--fg)]">{campus.campus_name}</span>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--muted)]">
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--amber)]" /> {primaryLabel}
          </span>
          {sNode && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--muted)]">
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--teal)]" /> {secondaryLabel}
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox="0 0 740 460"
        className="w-full h-auto rounded-xl bg-[var(--card)] border border-[var(--border)]"
        role="img"
        aria-label={`Campus map highlighting ${primaryNode}${secondaryNode ? ` and ${secondaryNode}` : ""}`}
      >
        {/* Walking Edges */}
        {campus.nodes.map((n) =>
          n.edges.map((e) => {
            const target = nodeMap.get(e.to);
            if (!target || n.id > target.id) return null;
            return (
              <line
                key={`${n.id}-${target.id}`}
                x1={n.x}
                y1={n.y}
                x2={target.x}
                y2={target.y}
                stroke="var(--border)"
                strokeWidth="2.5"
                strokeDasharray="4 4"
              />
            );
          })
        )}

        {/* Connecting line between primary and secondary match pins */}
        {pNode && sNode && pNode.id !== sNode.id && (
          <line
            x1={pNode.x}
            y1={pNode.y}
            x2={sNode.x}
            y2={sNode.y}
            stroke="var(--teal)"
            strokeWidth="3.5"
            strokeDasharray="6 4"
          />
        )}

        {/* Campus Nodes */}
        {campus.nodes.map((n) => {
          const isPrimary = n.id === primaryNode;
          const isSecondary = n.id === secondaryNode;
          return (
            <g key={n.id}>
              {(isPrimary || isSecondary) && (
                <circle
                  cx={n.x}
                  cy={n.y}
                  r="18"
                  fill={isPrimary ? "var(--amber)" : "var(--teal)"}
                  opacity="0.24"
                />
              )}
              <circle
                cx={n.x}
                cy={n.y}
                r={isPrimary || isSecondary ? 9 : 5.5}
                fill={
                  isPrimary
                    ? "var(--amber)"
                    : isSecondary
                    ? "var(--teal)"
                    : "var(--muted)"
                }
                stroke="#FFFFFF"
                strokeWidth="2"
              />
              <text
                x={n.x}
                y={n.y + 20}
                textAnchor="middle"
                fontSize="11"
                fontWeight={isPrimary || isSecondary ? "700" : "500"}
                fill={isPrimary || isSecondary ? "var(--fg)" : "var(--muted)"}
              >
                {n.name}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

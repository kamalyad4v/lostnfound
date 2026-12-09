"use client";

import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import type { SignalEntry } from "@/lib/types";

const RADAR_LABELS: Record<string, string> = {
  visual: "Visual",
  text: "Text",
  ocr: "OCR/ID",
  geo: "Geo",
  temporal: "Time",
  prior: "Prior",
};

export function SignalRadar({ signals }: { signals: Record<string, SignalEntry> }) {
  const data = Object.entries(RADAR_LABELS).map(([key, label]) => {
    const entry = signals[key];
    return {
      signal: label,
      score: entry?.available && entry.score !== null ? Math.round(entry.score * 100) : 0,
    };
  });

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart data={data}>
          <PolarGrid stroke="var(--border)" />
          <PolarAngleAxis
            dataKey="signal"
            tick={{ fill: "var(--fg)", fontSize: 12, fontWeight: 600 }}
          />
          <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
          <Radar
            name="Signal Match %"
            dataKey="score"
            stroke="#0E7C86"
            fill="#0E7C86"
            fillOpacity={0.32}
          />
          <Tooltip
            formatter={(val) => [`${val ?? 0}%`, "Score"]}
            contentStyle={{
              backgroundColor: "var(--card)",
              borderColor: "var(--border)",
              borderRadius: "12px",
              fontSize: "12px",
            }}
          />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}

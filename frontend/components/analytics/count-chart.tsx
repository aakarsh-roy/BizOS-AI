"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Period } from "@/lib/analytics";
import { formatDay } from "@/lib/days";
import { plural } from "@/lib/format";

export type CountKey = "conversations" | "leads" | "tickets" | "handoffs";

interface CountChartProps {
  rows: Period[];
  name: CountKey;
  /** What is counted: one and many. */
  noun: [string, string];
  height: number;
}

const TICK = { fill: "var(--muted)", fontSize: 12 };

/** Counts over time, one bar per day or week. Loaded only on the pages that show it. */
export default function CountChart({ rows, name, noun, height }: CountChartProps) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} title={`Number of ${noun[1]} over time`}>
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis
          dataKey="date"
          tickFormatter={(date: string) => formatDay(date)}
          tick={TICK}
          tickLine={false}
          axisLine={{ stroke: "var(--line-strong)" }}
          minTickGap={24}
          interval="preserveStartEnd"
        />
        <YAxis allowDecimals={false} width={28} tick={TICK} tickLine={false} axisLine={false} tickCount={4} />
        <Tooltip
          cursor={{ fill: "var(--hover)" }}
          isAnimationActive={false}
          content={({ active, payload }) => {
            const row = payload?.[0]?.payload as Period | undefined;
            if (!active || !row) return null;
            return (
              <div className="rounded-md border border-line bg-raised px-3 py-2 text-sm shadow-float">
                <p className="font-semibold">
                  {plural(row[name], ...noun)}
                </p>
                <p className="text-muted">{row.label}</p>
              </div>
            );
          }}
        />
        <Bar dataKey={name} fill="var(--chart-1)" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

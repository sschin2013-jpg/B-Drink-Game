"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface Series {
  key: string;
  label: string;
  color: string;
}

/** A small line chart of week-by-week values. */
export function LineChartCard({
  title,
  subtitle,
  data,
  series,
  weeks,
  zeroLine = false,
}: {
  title: string;
  subtitle?: string;
  data: Record<string, number>[];
  series: Series[];
  weeks: number;
  zeroLine?: boolean;
}) {
  return (
    <div className="card">
      <div className="mb-2">
        <div className="font-semibold">{title}</div>
        {subtitle && <div className="text-xs text-slate-500">{subtitle}</div>}
      </div>
      <div className="h-52">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 5, right: 10, bottom: 0, left: -15 }}>
            <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" />
            <XAxis dataKey="week" type="number" domain={[1, weeks]} tickCount={Math.min(weeks, 7)} fontSize={12} allowDecimals={false} />
            <YAxis fontSize={12} allowDecimals={false} />
            {zeroLine && <ReferenceLine y={0} stroke="#64748b" />}
            <Tooltip labelFormatter={(w) => `Week ${w}`} />
            {series.map((s) => (
              <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} dot={false} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {series.length > 1 && (
        <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-600">
          {series.map((s) => (
            <span key={s.key} className="flex items-center gap-1">
              <span className="inline-block h-2 w-3 rounded" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

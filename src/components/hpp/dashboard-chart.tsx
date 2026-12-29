'use client'

/** BarChart demandes 30j (Recharts) — chargé lazy depuis le dashboard. */
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'

export default function DashboardChart({ data }: { data: { day: string; count: number }[] }) {
  return (
    <div className="h-44 w-full" data-hpp-dashboard-chart>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis
            dataKey="day"
            tick={{ fontSize: 9, fill: 'var(--muted-foreground)' }}
            tickFormatter={(v: string) => v.slice(8)}
            interval={4}
            axisLine={false}
            tickLine={false}
          />
          <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }} axisLine={false} tickLine={false} />
          <Tooltip
            contentStyle={{ borderRadius: 12, border: '1px solid var(--border)', backgroundColor: 'var(--popover)', color: 'var(--popover-foreground)', fontSize: 12 }}
            labelFormatter={(v) => String(v)}
          />
          <Bar dataKey="count" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={14} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

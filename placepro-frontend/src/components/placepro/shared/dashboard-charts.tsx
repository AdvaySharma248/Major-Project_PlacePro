"use client";

import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, Pie, PieChart,
  PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from "recharts";

const tooltipStyle = {
  background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8,
  color: "var(--foreground)", fontSize: 12,
};

export function ReadinessDonut({ ready, notReady, total }: { ready: number; notReady: number; total: number }) {
  const values = [
    { name: "Ready", value: ready, color: "var(--primary)" },
    { name: "Not ready", value: notReady, color: "var(--warning)" },
  ].filter((item) => item.value > 0);
  return (
    <div>
      <div className="relative mx-auto h-56 max-w-sm">
        <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={values} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={70} outerRadius={95} strokeWidth={0}>{values.map((item) => <Cell key={item.name} fill={item.color} />)}</Pie><Tooltip contentStyle={tooltipStyle} formatter={(value) => [`${Number(value)} students`, ""]} /></PieChart></ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><span className="text-3xl font-semibold tabular-nums text-foreground">{total}</span><span className="text-xs text-muted-foreground">Students</span></div>
      </div>
      <div className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-xs"><span className="flex items-center gap-2"><i className="size-2.5 rounded-full bg-primary" />Ready: {ready}</span><span className="flex items-center gap-2"><i className="size-2.5 rounded-full bg-warning" />Not ready: {notReady}</span></div>
    </div>
  );
}

export function SkillRadar({ data }: { data: { id: string; label: string; score: number }[] }) {
  return <div className="h-72 w-full"><ResponsiveContainer width="100%" height="100%"><RadarChart data={data} outerRadius="68%"><PolarGrid stroke="var(--border)" /><PolarAngleAxis dataKey="label" tick={{ fill: "var(--foreground)", fontSize: 11 }} /><PolarRadiusAxis domain={[0, 100]} tickCount={5} tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} /><Radar dataKey="score" name="Average score" stroke="var(--primary)" fill="var(--primary)" fillOpacity={0.22} strokeWidth={2} /><Tooltip contentStyle={tooltipStyle} formatter={(value) => [`${Number(value).toFixed(1)}%`, "Average"]} /></RadarChart></ResponsiveContainer></div>;
}

export function PerformanceArea({ data }: { data: { date: string; score: number }[] }) {
  const chartData = data.map((item) => ({ ...item, displayDate: new Date(`${item.date}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" }) }));
  return <div className="h-72 w-full"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartData} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}><defs><linearGradient id="performanceFill" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="var(--primary)" stopOpacity={0.28} /><stop offset="95%" stopColor="var(--primary)" stopOpacity={0.02} /></linearGradient></defs><CartesianGrid stroke="var(--border)" strokeDasharray="4 4" vertical={false} /><XAxis dataKey="displayDate" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} tickLine={false} axisLine={false} /><YAxis domain={[0, 100]} tickFormatter={(value) => `${value}%`} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} tickLine={false} axisLine={false} /><Tooltip contentStyle={tooltipStyle} formatter={(value) => [`${Number(value).toFixed(1)}%`, "Average score"]} /><Area type="monotone" dataKey="score" stroke="var(--primary)" strokeWidth={2.5} fill="url(#performanceFill)" /></AreaChart></ResponsiveContainer></div>;
}

export function SectionBars({ data }: { data: { batchId: string; batchName: string; section: string; count: number }[] }) {
  const chartData = data.map((item) => ({ ...item, label: `${item.batchName} · ${item.section}` }));
  return <div className="h-72 w-full"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartData} layout="vertical" margin={{ top: 4, right: 35, left: 8, bottom: 0 }}><CartesianGrid stroke="var(--border)" strokeDasharray="4 4" horizontal={false} /><XAxis type="number" allowDecimals={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} tickLine={false} axisLine={false} /><YAxis type="category" dataKey="label" width={110} tick={{ fill: "var(--foreground)", fontSize: 10 }} tickLine={false} axisLine={false} /><Tooltip contentStyle={tooltipStyle} formatter={(value) => [`${Number(value)} students`, "Count"]} /><Bar dataKey="count" fill="var(--primary)" radius={[0, 5, 5, 0]} maxBarSize={28}><LabelList dataKey="count" position="right" fill="var(--foreground)" fontSize={11} /></Bar></BarChart></ResponsiveContainer></div>;
}

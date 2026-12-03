"use client";

import { ChartNoAxesCombined, ClipboardList, Gauge, GraduationCap, UserRound } from "lucide-react";
import { useAppStore } from "@/lib/placepro/store";
import { PageHeader } from "@/components/placepro/shared/page-header";
import { StatCard } from "@/components/placepro/shared/stat-card";
import { ChartCard, EmptyState } from "@/components/placepro/shared/states";
import { PerformanceArea, SkillRadar } from "@/components/placepro/shared/dashboard-charts";
import { PRBadge } from "@/components/placepro/shared/badges";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default function StudentDashboard() {
  const user = useAppStore((state) => state.user);
  const student = useAppStore((state) => state.students)[0];
  const dashboard = useAppStore((state) => state.dashboard);
  const loading = useAppStore((state) => state.isRefreshing);
  const error = useAppStore((state) => state.dataError);
  const navigate = useAppStore((state) => state.navigate);
  const skills = dashboard?.skillPerformance ?? [];
  const trend = dashboard?.performanceTrend ?? [];
  const recent = dashboard?.recentAssessments ?? [];

  return (
    <div className="space-y-6">
      <PageHeader title={`Welcome, ${student?.name || user?.name || "Student"}`} subtitle="Your current academic and placement-readiness summary." actions={<><Button variant="outline" onClick={() => navigate("my-profile")}><UserRound className="size-4" />View profile</Button><Button onClick={() => navigate("my-performance")}><ClipboardList className="size-4" />Assessment results</Button></>} />
      {error ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p> : null}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Overall performance" value={loading && !student ? "…" : `${student?.average ?? 0}%`} icon={Gauge} variant="hero" />
        <StatCard label="Assessment count" value={loading && dashboard?.assessmentCount === undefined ? "…" : dashboard?.assessmentCount ?? 0} icon={ClipboardList} />
        <StatCard label="Academic batch" value={student?.batch || "—"} icon={GraduationCap} />
        <Card className="gap-3 border-border p-5 shadow-none"><p className="text-[13px] font-medium text-muted-foreground">Placement readiness</p><div><PRBadge status={student?.prStatus || "NPR"} /></div><p className="text-xs text-muted-foreground">Calculated from retained assessment skill scores.</p></Card>
      </section>
      <section className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="My skill performance" description="Your average retained score for each assessed skill">{skills.length ? <SkillRadar data={skills} /> : <EmptyState icon={ChartNoAxesCombined} title="No skill results yet" description="Your skill chart will appear after your trainer imports assessment results." />}</ChartCard>
        <ChartCard title="My assessment trend" description="Your confirmed assessment scores over time">{trend.length ? <PerformanceArea data={trend} /> : <EmptyState icon={ChartNoAxesCombined} title="No assessment trend yet" description="Your performance trend will appear after results are imported." />}</ChartCard>
        <ChartCard title="Skill progress" description="Current score by assessed skill">{skills.length ? <div className="space-y-4">{skills.map((skill) => <div key={skill.id}><div className="mb-1.5 flex justify-between gap-4 text-sm"><span className="truncate font-medium">{skill.label}</span><span className="tabular-nums text-muted-foreground">{skill.score.toFixed(1)}%</span></div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.max(0, Math.min(100, skill.score))}%` }} /></div></div>)}</div> : <EmptyState icon={Gauge} title="No skill progress yet" description="Progress bars use the same confirmed skill results as your radar chart." />}</ChartCard>
        <ChartCard title="Recent results" description="Your five latest confirmed assessments" action={<Button size="sm" variant="ghost" onClick={() => navigate("my-performance")}>View all</Button>} bodyClassName="p-0">
          {recent.length ? <div className="divide-y divide-border">{recent.map((item) => <div key={item.id} className="flex items-center gap-3 px-5 py-3"><div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted"><ClipboardList className="size-4 text-muted-foreground" /></div><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{item.name}</p><p className="text-xs text-muted-foreground">{new Date(`${item.date}T00:00:00`).toLocaleDateString()} · {item.marks ?? 0}/{item.maxMarks ?? 0} marks</p></div><span className="text-sm font-semibold tabular-nums">{(item.percentage ?? 0).toFixed(1)}%</span></div>)}</div> : <EmptyState icon={ClipboardList} title="No assessment results yet" description="Your recent confirmed results will appear here." />}
        </ChartCard>
      </section>
    </div>
  );
}

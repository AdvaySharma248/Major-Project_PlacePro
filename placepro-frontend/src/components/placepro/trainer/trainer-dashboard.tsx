"use client";

import { ChartNoAxesCombined, ClipboardList, FileSpreadsheet, ShieldCheck, ShieldX, UsersRound } from "lucide-react";
import { useAppStore } from "@/lib/placepro/store";
import { PageHeader } from "@/components/placepro/shared/page-header";
import { StatCard } from "@/components/placepro/shared/stat-card";
import { EmptyState, ChartCard } from "@/components/placepro/shared/states";
import { PerformanceArea, ReadinessDonut, SectionBars, SkillRadar } from "@/components/placepro/shared/dashboard-charts";
import { PRBadge } from "@/components/placepro/shared/badges";
import { Button } from "@/components/ui/button";

export default function TrainerDashboard() {
  const user = useAppStore((state) => state.user);
  const dashboard = useAppStore((state) => state.dashboard);
  const loading = useAppStore((state) => state.isRefreshing);
  const error = useAppStore((state) => state.dataError);
  const navigate = useAppStore((state) => state.navigate);
  const value = (count?: number) => loading && count === undefined ? "…" : count ?? 0;
  const total = dashboard?.totalStudents ?? 0;
  const skills = dashboard?.skillPerformance ?? [];
  const trend = dashboard?.performanceTrend ?? [];
  const sections = dashboard?.sectionDistribution ?? [];
  const topStudents = dashboard?.topStudents ?? [];
  const recent = dashboard?.recentAssessments ?? [];

  return (
    <div className="space-y-6">
      <PageHeader title={`Welcome back, ${user?.name?.split(" ")[0] || "Trainer"}`} subtitle="A current view of student performance and placement readiness." actions={<><Button variant="outline" onClick={() => navigate("assessments")}><ClipboardList className="size-4" />View assessments</Button><Button onClick={() => navigate("import")}><FileSpreadsheet className="size-4" />Import results</Button></>} />
      {error ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p> : null}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Assigned students" value={value(dashboard?.totalStudents)} icon={UsersRound} variant="hero" />
        <StatCard label="Placement ready" value={value(dashboard?.prCount)} icon={ShieldCheck} />
        <StatCard label="Not placement ready" value={value(dashboard?.nprCount)} icon={ShieldX} />
        <StatCard label="Assessments conducted" value={value(dashboard?.assessmentsConducted)} icon={ClipboardList} />
      </section>
      <section className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Placement readiness" description="Current distribution across assigned students">{total ? <ReadinessDonut ready={dashboard?.prCount ?? 0} notReady={dashboard?.nprCount ?? 0} total={total} /> : <EmptyState icon={UsersRound} title="No assigned students" description="Assign students to one of your batches to see their readiness distribution." action={<Button size="sm" variant="outline" onClick={() => navigate("batches")}>Manage batches</Button>} />}</ChartCard>
        <ChartCard title="Skill performance" description="Average retained skill scores across assigned students">{skills.length ? <SkillRadar data={skills} /> : <EmptyState icon={ChartNoAxesCombined} title="No skill results yet" description="Import an assessment to populate the skill performance chart." action={<Button size="sm" variant="outline" onClick={() => navigate("import")}>Import results</Button>} />}</ChartCard>
        <ChartCard title="Assessment performance" description="Average confirmed assessment scores over time">{trend.length ? <PerformanceArea data={trend} /> : <EmptyState icon={ChartNoAxesCombined} title="No assessment trend yet" description="A trend appears after confirmed assessment results are imported." />}</ChartCard>
        <ChartCard title="Section-wise students" description="Students in each assigned batch and section">{sections.length ? <SectionBars data={sections} /> : <EmptyState icon={UsersRound} title="No section data" description="Section distribution appears after students are assigned to a batch section." />}</ChartCard>
      </section>
      <section className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Top students" description="Highest averages from confirmed assessments" action={<Button size="sm" variant="ghost" onClick={() => navigate("students")}>All students</Button>} bodyClassName="p-0">
          {topStudents.length ? <div className="divide-y divide-border">{topStudents.map((student, index) => <button key={student.id} type="button" onClick={() => navigate("student-profile", { id: student.id })} className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-muted/50"><span className="w-5 text-xs tabular-nums text-muted-foreground">{index + 1}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{student.name}</span><span className="block truncate text-xs text-muted-foreground">{student.rollNumber} · Section {student.section || "—"}</span></span><PRBadge status={student.prStatus} /><span className="w-12 text-right text-sm font-semibold tabular-nums">{student.average}%</span></button>)}</div> : <EmptyState icon={UsersRound} title="No ranked students yet" description="Students appear here after they receive confirmed assessment results." />}
        </ChartCard>
        <ChartCard title="Recent assessments" description="Latest confirmed result imports" action={<Button size="sm" variant="ghost" onClick={() => navigate("assessments")}>View all</Button>} bodyClassName="p-0">
          {recent.length ? <div className="divide-y divide-border">{recent.map((item) => <div key={item.id} className="flex items-center gap-3 px-5 py-3"><div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted"><ClipboardList className="size-4 text-muted-foreground" /></div><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{item.name}</p><p className="truncate text-xs text-muted-foreground">{item.batch} · {new Date(`${item.date}T00:00:00`).toLocaleDateString()}</p></div><span className="text-xs tabular-nums text-muted-foreground">{item.evaluatedCount ?? 0} results</span></div>)}</div> : <EmptyState icon={ClipboardList} title="No assessments yet" description="Confirmed result imports will appear here." action={<Button size="sm" variant="outline" onClick={() => navigate("import")}>Import results</Button>} />}
        </ChartCard>
      </section>
    </div>
  );
}

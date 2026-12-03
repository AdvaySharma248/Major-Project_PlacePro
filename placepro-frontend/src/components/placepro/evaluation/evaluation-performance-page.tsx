"use client";

import { Gauge } from "lucide-react";
import { useAppStore } from "@/lib/placepro/store";
import { skillEntries } from "@/lib/placepro/skill-taxonomy";
import { PageHeader, SectionHeading } from "@/components/placepro/shared/page-header";
import { PRBadge, ScorePill } from "@/components/placepro/shared/badges";
import { EmptyState } from "@/components/placepro/shared/states";
import { Card } from "@/components/ui/card";

export default function EvaluationPerformancePage() {
  const user = useAppStore((state) => state.user);
  const students = useAppStore((state) => state.students);
  const assessments = useAppStore((state) => state.assessments);
  const skills = useAppStore((state) => state.skills);
  const student = students.find((item) => item.id === user?.studentId) ?? students[0];

  if (!student) return <EmptyState icon={Gauge} title="Performance unavailable" description="Your student record could not be loaded." />;

  const scores = skillEntries(student, skills);

  return (
    <div className="space-y-6">
      <PageHeader title="My Performance" subtitle="Skill scores, assessment history, and placement readiness." />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-border p-5 shadow-none"><p className="text-xs text-muted-foreground">Overall score</p><p className="mt-2 text-3xl font-semibold">{student.average}%</p></Card>
        <Card className="border-border p-5 shadow-none"><p className="text-xs text-muted-foreground">Assessments</p><p className="mt-2 text-3xl font-semibold">{assessments.length}</p></Card>
        <Card className="border-border p-5 shadow-none"><p className="mb-3 text-xs text-muted-foreground">Readiness</p><PRBadge status={student.prStatus} /></Card>
      </div>

      <Card className="overflow-hidden border-border p-0 shadow-none">
        <div className="border-b border-border px-5 py-4"><SectionHeading title="Skill-wise averages" description="Scores calculated from confirmed assessments." /></div>
        {scores.length ? <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-3 pl-5 pr-2 font-medium">Skill</th><th className="px-2 py-3 font-medium">Domain</th><th className="py-3 pl-2 pr-5 text-right font-medium">Average</th></tr></thead><tbody>{scores.map((entry) => <tr key={entry.id} className="border-b border-border/60 last:border-0"><td className="py-3 pl-5 pr-2 font-medium">{entry.name}</td><td className="px-2 py-3 text-muted-foreground">{entry.domain}</td><td className="py-3 pl-2 pr-5 text-right"><ScorePill value={entry.score} suffix="%" /></td></tr>)}</tbody></table></div> : <p className="p-5 text-sm text-muted-foreground">No skill scores are available.</p>}
      </Card>

      <Card className="overflow-hidden border-border p-0 shadow-none">
        <div className="border-b border-border px-5 py-4"><SectionHeading title="Assessment history" description="Your confirmed imported results." /></div>
        {assessments.length ? <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-sm"><thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-3 pl-5 pr-2 font-medium">Assessment</th><th className="px-2 py-3 font-medium">Type</th><th className="px-2 py-3 font-medium">Date</th><th className="px-2 py-3 font-medium">Marks</th><th className="py-3 pl-2 pr-5 text-right font-medium">Score</th></tr></thead><tbody>{assessments.map((assessment) => { const result = assessment.results[0]; return <tr key={assessment.id} className="border-b border-border/60 last:border-0"><td className="py-3 pl-5 pr-2 font-medium">{assessment.name}</td><td className="px-2 py-3 capitalize">{assessment.type.replace("-", " ")}</td><td className="px-2 py-3 text-muted-foreground">{new Date(assessment.date).toLocaleDateString("en-IN")}</td><td className="px-2 py-3 tabular">{result ? `${result.marks}/${result.maxMarks}` : "—"}</td><td className="py-3 pl-2 pr-5 text-right"><ScorePill value={result?.percentage} suffix="%" /></td></tr>; })}</tbody></table></div> : <p className="p-5 text-sm text-muted-foreground">No assessment history is available.</p>}
      </Card>
    </div>
  );
}

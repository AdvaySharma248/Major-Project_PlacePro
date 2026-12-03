"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, GraduationCap, UserRound } from "lucide-react";
import { api, type StudentAssessment } from "@/lib/placepro/api";
import { skillEntries } from "@/lib/placepro/skill-taxonomy";
import { useAppStore } from "@/lib/placepro/store";
import { PageHeader, SectionHeading } from "@/components/placepro/shared/page-header";
import { PRBadge, ScorePill } from "@/components/placepro/shared/badges";
import { EmptyState } from "@/components/placepro/shared/states";
import { InfoRow, UserAvatar } from "@/components/placepro/shared/misc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { Student } from "@/types";

export default function EvaluationStudentProfile() {
  const route = useAppStore((state) => state.route);
  const skills = useAppStore((state) => state.skills);
  const navigate = useAppStore((state) => state.navigate);
  const studentId = route.params?.studentId;
  const [student, setStudent] = useState<Student>();
  const [history, setHistory] = useState<StudentAssessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!studentId) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    Promise.all([api.student(studentId), api.studentAssessments(studentId)])
      .then(([studentResponse, historyResponse]) => {
        if (!active) return;
        setStudent(studentResponse);
        setHistory(historyResponse.items);
      })
      .catch((requestError) => {
        if (active) setError(requestError instanceof Error ? requestError.message : "Unable to load student profile.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [studentId]);

  const scores = useMemo(() => student ? skillEntries(student, skills) : [], [skills, student]);

  if (loading) return <div className="p-8 text-sm text-muted-foreground">Loading student profile…</div>;
  if (!student || error) {
    return <EmptyState icon={UserRound} title="Student profile unavailable" description={error || "Choose a student from the roster."} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={student.name}
        subtitle={`${student.rollNumber} · ${student.batch} · Section ${student.section || "Unassigned"}`}
        actions={<Button variant="outline" onClick={() => navigate("students")}><ArrowLeft className="size-4" /> Back to students</Button>}
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="border-border p-5 shadow-none lg:col-span-2">
          <div className="flex items-center gap-4">
            <UserAvatar name={student.name} size="lg" />
            <div><h2 className="text-lg font-semibold">Basic profile</h2><p className="text-sm text-muted-foreground">Placement-cell student record</p></div>
          </div>
          <div className="mt-5 divide-y divide-border">
            <InfoRow label="Email">{student.email}</InfoRow>
            <InfoRow label="Roll number">{student.rollNumber}</InfoRow>
            <InfoRow label="Batch">{student.batch}</InfoRow>
            <InfoRow label="Section">{student.section || "Unassigned"}</InfoRow>
            <InfoRow label="CGPA">{student.cgpa.toFixed(2)}</InfoRow>
          </div>
        </Card>
        <Card className="border-border p-5 shadow-none">
          <div className="flex items-center gap-2 text-sm font-semibold"><GraduationCap className="size-4 text-primary" /> Readiness summary</div>
          <div className="mt-5 space-y-4">
            <div><p className="text-xs text-muted-foreground">Overall score</p><p className="mt-1 text-3xl font-semibold">{student.average}%</p></div>
            <div><p className="mb-2 text-xs text-muted-foreground">Status</p><PRBadge status={student.prStatus} /></div>
            <p className="text-xs leading-relaxed text-muted-foreground">Readiness is calculated from retained assessment and skill results.</p>
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden border-border p-0 shadow-none">
        <div className="border-b border-border px-5 py-4"><SectionHeading title="Skill-wise average scores" description="Average of confirmed assessment ratings." /></div>
        {scores.length ? (
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-3 pl-5 pr-2 font-medium">Skill</th><th className="px-2 py-3 font-medium">Domain</th><th className="py-3 pl-2 pr-5 text-right font-medium">Average</th></tr></thead><tbody>{scores.map((entry) => <tr key={entry.id} className="border-b border-border/60 last:border-0"><td className="py-3 pl-5 pr-2 font-medium">{entry.name}</td><td className="px-2 py-3 text-muted-foreground">{entry.domain}</td><td className="py-3 pl-2 pr-5 text-right"><ScorePill value={entry.score} suffix="%" /></td></tr>)}</tbody></table></div>
        ) : <p className="p-5 text-sm text-muted-foreground">No skill scores have been recorded.</p>}
      </Card>

      <Card className="overflow-hidden border-border p-0 shadow-none">
        <div className="border-b border-border px-5 py-4"><SectionHeading title="Assessment history" description="Confirmed assessment results for this student." /></div>
        {history.length ? (
          <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-sm"><thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-3 pl-5 pr-2 font-medium">Assessment</th><th className="px-2 py-3 font-medium">Type</th><th className="px-2 py-3 font-medium">Date</th><th className="px-2 py-3 font-medium">Marks</th><th className="py-3 pl-2 pr-5 text-right font-medium">Score</th></tr></thead><tbody>{history.map((assessment) => <tr key={assessment.assessmentId} className="border-b border-border/60 last:border-0"><td className="py-3 pl-5 pr-2 font-medium">{assessment.name}</td><td className="px-2 py-3 capitalize">{assessment.type.replace("-", " ")}</td><td className="px-2 py-3 text-muted-foreground">{new Date(assessment.date).toLocaleDateString("en-IN")}</td><td className="px-2 py-3 tabular">{assessment.marks}/{assessment.maxMarks}</td><td className="py-3 pl-2 pr-5 text-right"><ScorePill value={assessment.percentage} suffix="%" /></td></tr>)}</tbody></table></div>
        ) : <p className="p-5 text-sm text-muted-foreground">No assessment history is available.</p>}
      </Card>
    </div>
  );
}

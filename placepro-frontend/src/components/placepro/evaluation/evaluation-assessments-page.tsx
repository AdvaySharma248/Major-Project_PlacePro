"use client";

import { useMemo, useState } from "react";
import { ClipboardList, Eye, FileSpreadsheet } from "lucide-react";
import { api } from "@/lib/placepro/api";
import { useAppStore } from "@/lib/placepro/store";
import { PageHeader, SectionHeading } from "@/components/placepro/shared/page-header";
import { FilterSelect, SearchInput } from "@/components/placepro/shared/controls";
import { ScorePill, StatusBadge } from "@/components/placepro/shared/badges";
import { EmptyState } from "@/components/placepro/shared/states";
import { TablePagination } from "@/components/placepro/shared/misc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Assessment } from "@/types";

const PAGE_SIZE = 10;

export default function EvaluationAssessmentsPage() {
  const assessments = useAppStore((state) => state.assessments);
  const batches = useAppStore((state) => state.batches);
  const navigate = useAppStore((state) => state.navigate);
  const [query, setQuery] = useState("");
  const [batch, setBatch] = useState("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Assessment | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [error, setError] = useState("");

  const filtered = useMemo(() => assessments.filter((assessment) => {
    const matchesQuery = assessment.name.toLowerCase().includes(query.trim().toLowerCase());
    const selectedBatch = batches.find((item) => item.id === batch);
    const matchesBatch = batch === "all" || assessment.batch === batch || assessment.batch === selectedBatch?.name;
    return matchesQuery && matchesBatch;
  }), [assessments, batch, batches, query]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const rows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const openDetails = async (assessment: Assessment) => {
    setLoadingDetails(true);
    setError("");
    try {
      setSelected(await api.assessment(assessment.id));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to load assessment results.");
      setSelected(assessment);
    } finally {
      setLoadingDetails(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Assessments"
        subtitle="Basic assessment records and imported student results."
        actions={<Button onClick={() => navigate("import")}><FileSpreadsheet className="size-4" /> Import assessment</Button>}
      />

      <Card className="border-border p-4 shadow-none">
        <div className="grid gap-3 md:grid-cols-[minmax(220px,1fr)_220px]">
          <SearchInput value={query} onChange={(value) => { setQuery(value); setPage(1); }} placeholder="Search assessment name" />
          <FilterSelect value={batch} onChange={(value) => { setBatch(value); setPage(1); }} options={batches.map((item) => ({ label: item.name, value: item.id }))} allLabel="All batches" ariaLabel="Filter assessments by batch" />
        </div>
      </Card>

      <Card className="overflow-hidden border-border p-0 shadow-none">
        <div className="border-b border-border px-5 py-4"><SectionHeading title="Assessment results" description={`${filtered.length} records in the current view.`} /></div>
        {rows.length === 0 ? (
          <EmptyState icon={ClipboardList} title="No assessments found" description="Import a spreadsheet or change the current search filters." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-3 pl-5 pr-2 font-medium">Assessment</th><th className="px-2 py-3 font-medium">Type</th><th className="px-2 py-3 font-medium">Batch</th><th className="px-2 py-3 font-medium">Date</th><th className="px-2 py-3 font-medium">Students</th><th className="px-2 py-3 font-medium">Average</th><th className="py-3 pl-2 pr-5 text-right font-medium">Action</th></tr></thead>
                <tbody>{rows.map((assessment) => <tr key={assessment.id} className="border-b border-border/60 last:border-0 hover:bg-muted/50"><td className="py-3 pl-5 pr-2 font-medium">{assessment.name}</td><td className="px-2 py-3"><StatusBadge tone="info">{assessment.type === "exam" ? "Exam" : "Mock interview"}</StatusBadge></td><td className="px-2 py-3">{assessment.batch}</td><td className="px-2 py-3 text-muted-foreground">{new Date(assessment.date).toLocaleDateString("en-IN")}</td><td className="px-2 py-3 tabular">{assessment.evaluatedCount ?? assessment.results.length}</td><td className="px-2 py-3"><ScorePill value={assessment.averageScore ?? 0} suffix="%" /></td><td className="py-3 pl-2 pr-5 text-right"><Button size="sm" variant="ghost" onClick={() => void openDetails(assessment)}><Eye className="size-4" /> View results</Button></td></tr>)}</tbody>
              </table>
            </div>
            <TablePagination page={safePage} pageCount={pageCount} total={filtered.length} onPageChange={setPage} />
          </>
        )}
      </Card>

      <Dialog open={selected !== null} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <DialogContent className="max-w-3xl gap-0 overflow-hidden p-0">
          <DialogHeader className="border-b border-border px-5 py-4">
            <DialogTitle>{selected?.name ?? "Assessment results"}</DialogTitle>
            <DialogDescription>{selected ? `${selected.batch} · ${new Date(selected.date).toLocaleDateString("en-IN")}` : ""}</DialogDescription>
          </DialogHeader>
          {loadingDetails ? <p className="p-6 text-sm text-muted-foreground">Loading results…</p> : error ? <p className="p-6 text-sm text-danger">{error}</p> : selected?.results.length ? (
            <div className="max-h-[60vh] overflow-auto"><table className="w-full text-sm"><thead className="sticky top-0 bg-card"><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-3 pl-5 pr-2 font-medium">Student</th><th className="px-2 py-3 font-medium">Roll number</th><th className="px-2 py-3 font-medium">Marks</th><th className="py-3 pl-2 pr-5 text-right font-medium">Score</th></tr></thead><tbody>{selected.results.map((result) => <tr key={result.studentId} className="border-b border-border/60 last:border-0"><td className="py-3 pl-5 pr-2 font-medium">{result.studentName ?? `Student ${result.studentId}`}</td><td className="px-2 py-3 text-muted-foreground">{result.rollNumber ?? "—"}</td><td className="px-2 py-3 tabular">{result.marks}/{result.maxMarks}</td><td className="py-3 pl-2 pr-5 text-right"><ScorePill value={result.percentage} suffix="%" /></td></tr>)}</tbody></table></div>
          ) : <p className="p-6 text-sm text-muted-foreground">No student results are available.</p>}
        </DialogContent>
      </Dialog>
    </div>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Eye, UsersRound } from "lucide-react";
import { api } from "@/lib/placepro/api";
import { useAppStore } from "@/lib/placepro/store";
import { PageHeader } from "@/components/placepro/shared/page-header";
import { FilterSelect, SearchInput } from "@/components/placepro/shared/controls";
import { PRBadge, ScorePill } from "@/components/placepro/shared/badges";
import { EmptyState, TableSkeleton } from "@/components/placepro/shared/states";
import { TablePagination } from "@/components/placepro/shared/misc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { Student } from "@/types";

const PAGE_SIZE = 10;

export default function EvaluationStudentsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const batches = useAppStore((state) => state.batches);
  const navigate = useAppStore((state) => state.navigate);
  const [result, setResult] = useState<{ items: Student[]; total: number; page: number }>({ items: [], total: 0, page: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const query = searchParams.get("q") ?? "";
  const batchId = searchParams.get("batchId") ?? "all";
  const section = searchParams.get("section") ?? "all";
  const page = Math.max(1, Number(searchParams.get("page") ?? 1) || 1);

  const updateQuery = (patch: Record<string, string>) => {
    const next = new URLSearchParams(searchParams.toString());
    Object.entries(patch).forEach(([key, value]) => {
      if (!value || value === "all" || (key === "page" && value === "1")) next.delete(key);
      else next.set(key, value);
    });
    router.push(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  const sections = useMemo(() => {
    const source = batchId === "all" ? batches : batches.filter((batch) => batch.id === batchId);
    return [...new Set(source.flatMap((batch) => batch.sections))].sort();
  }, [batchId, batches]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    api.listStudents({
      q: query || undefined,
      batchId: batchId === "all" ? undefined : batchId,
      section: section === "all" ? undefined : section,
      page,
      pageSize: PAGE_SIZE,
    }).then((response) => {
      if (active) setResult({ items: response.items, total: response.total, page: response.page });
    }).catch((requestError) => {
      if (active) setError(requestError instanceof Error ? requestError.message : "Unable to load students.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [batchId, page, query, section]);

  const pageCount = Math.max(1, Math.ceil(result.total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <PageHeader title="Students" subtitle={`${result.total} students match the current search and filters.`} />

      <Card className="border-border p-4 shadow-none">
        <div className="grid gap-3 md:grid-cols-[minmax(220px,1fr)_220px_180px]">
          <SearchInput
            value={query}
            onChange={(value) => updateQuery({ q: value, page: "1" })}
            placeholder="Search name, roll number or email"
          />
          <FilterSelect
            value={batchId}
            onChange={(value) => updateQuery({ batchId: value, section: "all", page: "1" })}
            options={batches.map((batch) => ({ label: batch.name, value: batch.id }))}
            allLabel="All batches"
            ariaLabel="Filter by batch"
          />
          <FilterSelect
            value={section}
            onChange={(value) => updateQuery({ section: value, page: "1" })}
            options={sections.map((value) => ({ label: value, value }))}
            allLabel="All sections"
            ariaLabel="Filter by section"
          />
        </div>
      </Card>

      <Card className="overflow-hidden border-border p-0 shadow-none">
        {loading ? <TableSkeleton rows={8} /> : error ? (
          <div className="p-6 text-sm text-danger" role="alert">{error}</div>
        ) : batches.length === 0 ? (
          <EmptyState icon={UsersRound} title="No batches assigned" description="Create a batch or recover an existing trainer assignment from My Batches." />
        ) : result.items.length === 0 && (query || batchId !== "all" || section !== "all") ? (
          <EmptyState icon={UsersRound} title="No students match these filters" description="Try a different search, batch, or section." />
        ) : result.items.length === 0 ? (
          <EmptyState icon={UsersRound} title="No students assigned" description="Your assigned batches do not contain any authorized student records yet." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-3 pl-5 pr-2 font-medium">Student</th>
                    <th className="px-2 py-3 font-medium">Roll number</th>
                    <th className="px-2 py-3 font-medium">Batch / section</th>
                    <th className="px-2 py-3 font-medium">CGPA</th>
                    <th className="px-2 py-3 font-medium">Overall score</th>
                    <th className="px-2 py-3 font-medium">Readiness</th>
                    <th className="py-3 pl-2 pr-5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((student) => (
                    <tr key={student.id} className="border-b border-border/60 last:border-0 hover:bg-muted/50">
                      <td className="py-3 pl-5 pr-2 font-medium text-foreground">{student.name}</td>
                      <td className="px-2 py-3 text-muted-foreground">{student.rollNumber}</td>
                      <td className="px-2 py-3">{student.batch} · {student.section || "Unassigned"}</td>
                      <td className="px-2 py-3 tabular">{student.cgpa.toFixed(2)}</td>
                      <td className="px-2 py-3"><ScorePill value={student.average} suffix="%" /></td>
                      <td className="px-2 py-3"><PRBadge status={student.prStatus} /></td>
                      <td className="py-3 pl-2 pr-5 text-right">
                        <Button size="sm" variant="ghost" onClick={() => navigate("student-profile", { studentId: student.id })}>
                          <Eye className="size-4" /> View profile
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination page={result.page} pageCount={pageCount} total={result.total} onPageChange={(value) => updateQuery({ page: String(value) })} />
          </>
        )}
      </Card>
    </div>
  );
}

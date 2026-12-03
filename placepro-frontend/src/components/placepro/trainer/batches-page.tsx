"use client";

import { useEffect, useState } from "react";
import { GraduationCap, List, Plus, UserPlus, Users } from "lucide-react";
import type { Batch } from "@/types";
import { useAppStore } from "@/lib/placepro/store";
import { api, type BatchStats } from "@/lib/placepro/api";
import { PageHeader } from "@/components/placepro/shared/page-header";
import { EmptyState } from "@/components/placepro/shared/states";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AddBatchDialog } from "./add-batch-dialog";
import { AssignStudentsDialog } from "./assign-students-dialog";
import { AddStudentDialog } from "./add-student-dialog";

export default function BatchesPage({ initialAddOpen = false }: { initialAddOpen?: boolean }) {
  const batches = useAppStore((state) => state.batches);
  const navigate = useAppStore((state) => state.navigate);
  const [stats, setStats] = useState<Record<string, BatchStats>>({});
  const [statsError, setStatsError] = useState("");
  const [addOpen, setAddOpen] = useState(initialAddOpen);
  const [assignmentBatch, setAssignmentBatch] = useState<Batch>();
  const [studentBatch, setStudentBatch] = useState<Batch>();
  const [showAll, setShowAll] = useState(false);
  const [allBatches, setAllBatches] = useState<Batch[]>([]);
  const [allLoading, setAllLoading] = useState(false);
  const [assigningId, setAssigningId] = useState("");

  useEffect(() => {
    if (!showAll) return;
    let active = true;
    setAllLoading(true); setStatsError("");
    api.allBatches().then((items) => { if (active) setAllBatches(items); })
      .catch((reason) => { if (active) setStatsError(reason instanceof Error ? reason.message : "Unable to load all batches."); })
      .finally(() => { if (active) setAllLoading(false); });
    return () => { active = false; };
  }, [showAll, batches]);

  useEffect(() => {
    let active = true;
    setStatsError("");
    if (showAll) return () => { active = false; };
    Promise.allSettled(batches.map((batch) => api.batchStats(batch.id))).then((results) => {
      if (!active) return;
      const next: Record<string, BatchStats> = {};
      results.forEach((result, index) => { if (result.status === "fulfilled") next[batches[index].id] = result.value; });
      setStats(next);
      if (results.some((result) => result.status === "rejected")) setStatsError("Some batch counts could not be loaded. Refresh the page or check the backend connection.");
    });
    return () => { active = false; };
  }, [batches, showAll]);

  async function assignBatch(batch: Batch) {
    setAssigningId(batch.id); setStatsError("");
    try {
      await api.assignBatch(batch.id);
      await useAppStore.getState().refreshData();
      setAllBatches((current) => current.map((item) => item.id === batch.id ? { ...item, assigned: true } : item));
    } catch (reason) {
      setStatsError(reason instanceof Error ? reason.message : "Unable to assign this batch.");
    } finally { setAssigningId(""); }
  }

  const visibleBatches = showAll ? allBatches : batches;

  return (
    <div className="space-y-6">
      <PageHeader title="My Batches" subtitle="Academic batches and sections assigned to your trainer account."
        actions={<div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => setShowAll((value) => !value)}><List className="size-4" />{showAll ? "My Batches" : "All Batches"}</Button><Button onClick={() => setAddOpen(true)}><Plus className="size-4" />Add Batch</Button></div>} />
      <AddBatchDialog open={addOpen} onOpenChange={setAddOpen} />
      <AssignStudentsDialog batch={assignmentBatch} open={Boolean(assignmentBatch)} onOpenChange={(open) => { if (!open) setAssignmentBatch(undefined); }} />
      <AddStudentDialog batch={studentBatch} open={Boolean(studentBatch)} onOpenChange={(open) => { if (!open) setStudentBatch(undefined); }} />
      {statsError ? <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">{statsError}</p> : null}
      {allLoading ? <p className="text-sm text-muted-foreground">Loading batches…</p> : !visibleBatches.length ? (
        <Card className="border-border p-0 shadow-none">
          <EmptyState icon={GraduationCap} title="No assigned batches" description="No active academic batch is assigned to this trainer account." />
        </Card>
      ) : (
        <section className="grid gap-4 lg:grid-cols-2">
          {visibleBatches.map((batch) => {
            const summary = stats[batch.id];
            return (
              <Card key={batch.id} className="gap-0 overflow-hidden border-border p-0 shadow-none">
                <div className="border-b border-border px-5 py-4">
                  <h2 className="text-base font-semibold">{batch.name}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{batch.department || "Academic batch"} · {batch.academicYears}</p>
                  <div className="mt-3 flex items-center gap-2 text-sm"><Users className="size-4 text-muted-foreground" />{summary?.studentCount ?? batch.studentCount ?? 0} students{showAll ? ` · ${batch.assigned ? "Assigned to you" : "Not assigned"}` : ""}</div>
                </div>
                <div className="space-y-2 p-5">
                  {batch.sections.length ? batch.sections.map((section) => (
                    <button key={section} type="button" onClick={() => navigate("students", { batchId: batch.id, section })}
                      className="flex w-full items-center justify-between rounded-lg border border-border px-3 py-2 text-left hover:bg-muted/60">
                      <span className="text-sm font-medium">Section {section}</span>
                      <span className="text-xs text-muted-foreground">{summary?.sectionCounts.find((item) => item.section === section)?.count ?? 0} students</span>
                    </button>
                  )) : <p className="text-sm text-muted-foreground">No sections configured.</p>}
                </div>
                <div className="flex flex-wrap gap-2 border-t border-border px-5 py-3">
                  {batch.assigned !== false ? <><Button size="sm" variant="outline" onClick={() => navigate("students", { batchId: batch.id })}><Users className="size-4" />Open batch</Button>
                    <Button size="sm" variant="outline" onClick={() => setStudentBatch(batch)}><Plus className="size-4" />Add student</Button>
                    <Button size="sm" variant="outline" onClick={() => setAssignmentBatch(batch)}><UserPlus className="size-4" />Assign existing</Button></>
                    : <Button size="sm" disabled={assigningId === batch.id} onClick={() => void assignBatch(batch)}><UserPlus className="size-4" />{assigningId === batch.id ? "Assigning…" : "Assign to me"}</Button>}
                </div>
              </Card>
            );
          })}
        </section>
      )}
    </div>
  );
}

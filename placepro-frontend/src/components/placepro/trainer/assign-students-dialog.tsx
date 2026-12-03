"use client";

import { useEffect, useState } from "react";
import type { Batch } from "@/types";
import { api, type AssignmentCandidate } from "@/lib/placepro/api";
import { useAppStore } from "@/lib/placepro/store";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function AssignStudentsDialog({ batch, open, onOpenChange }: {
  batch?: Batch; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const refreshData = useAppStore((state) => state.refreshData);
  const [candidates, setCandidates] = useState<AssignmentCandidate[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [section, setSection] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !batch) return;
    let active = true;
    setLoading(true); setError(""); setSelected([]); setSection(batch.sections[0] || "");
    api.assignmentCandidates(batch.id)
      .then((items) => { if (active) setCandidates(items); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Unable to load recoverable students."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, batch]);

  async function assign() {
    if (!batch || !selected.length || !section) return setError("Select students and a section.");
    setSaving(true); setError("");
    try {
      await api.assignStudents(batch.id, selected, section);
      await refreshData();
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to assign selected students.");
    } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Assign recoverable students</DialogTitle>
          <DialogDescription>Only students already linked by batch ID or an unambiguous legacy batch name are shown.</DialogDescription>
        </DialogHeader>
        {loading ? <p className="text-sm text-muted-foreground">Loading recoverable students…</p> : candidates.length ? (
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {candidates.map((student) => (
              <label key={student.id} className="flex items-center gap-3 rounded-lg border border-border p-3 text-sm">
                <Checkbox checked={selected.includes(student.id)} onCheckedChange={(checked) =>
                  setSelected((current) => checked ? [...current, student.id] : current.filter((id) => id !== student.id))} />
                <span className="min-w-0 flex-1"><strong className="block truncate">{student.name}</strong>
                  <span className="text-xs text-muted-foreground">{student.rollNumber} · {student.reason === "missing-section" ? "Section needs recovery" : "Legacy batch name matched"}</span></span>
              </label>
            ))}
          </div>
        ) : <p className="rounded-lg border border-border p-4 text-sm text-muted-foreground">No safely recoverable students are waiting for assignment.</p>}
        <Select value={section} onValueChange={setSection}><SelectTrigger><SelectValue placeholder="Select section" /></SelectTrigger>
          <SelectContent>{batch?.sections.map((value) => <SelectItem key={value} value={value}>Section {value}</SelectItem>)}</SelectContent></Select>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={saving || !selected.length} onClick={() => void assign()}>{saving ? "Assigning…" : "Assign students"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { useEffect, useState } from "react";
import type { Batch } from "@/types";
import { api } from "@/lib/placepro/api";
import { useAppStore } from "@/lib/placepro/store";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function AddStudentDialog({ batch, open, onOpenChange }: {
  batch?: Batch; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const refreshData = useAppStore((state) => state.refreshData);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [rollNumber, setRollNumber] = useState("");
  const [section, setSection] = useState("");
  const [cgpa, setCgpa] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !batch) return;
    setName(""); setEmail(""); setRollNumber(""); setSection(batch.sections[0] || ""); setCgpa(""); setError("");
  }, [open, batch]);

  async function submit() {
    if (!batch) return;
    if (!name.trim() || !email.trim() || !rollNumber.trim() || !section) return setError("Name, email, roll number, and section are required.");
    const parsedCgpa = cgpa === "" ? undefined : Number(cgpa);
    if (parsedCgpa !== undefined && (!Number.isFinite(parsedCgpa) || parsedCgpa < 0 || parsedCgpa > 10)) return setError("CGPA must be between 0 and 10.");
    setSaving(true); setError("");
    try {
      await api.createStudent({ name: name.trim(), email: email.trim(), rollNumber: rollNumber.trim(), batchId: batch.id, section, cgpa: parsedCgpa });
      await refreshData();
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to add this student.");
    } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Add student</DialogTitle><DialogDescription>Add a new roster entry to {batch?.name || "this batch"}. This does not create a student login account.</DialogDescription></DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="student-name">Full name</Label><Input id="student-name" value={name} onChange={(event) => setName(event.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="student-roll">Roll number</Label><Input id="student-roll" value={rollNumber} onChange={(event) => setRollNumber(event.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="student-email">Email</Label><Input id="student-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></div>
          <div className="space-y-1.5"><Label>Section</Label><Select value={section} onValueChange={setSection}><SelectTrigger><SelectValue placeholder="Select section" /></SelectTrigger><SelectContent>{batch?.sections.map((value) => <SelectItem key={value} value={value}>Section {value}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5"><Label htmlFor="student-cgpa">CGPA (optional)</Label><Input id="student-cgpa" type="number" min="0" max="10" step="0.01" value={cgpa} onChange={(event) => setCgpa(event.target.value)} /></div>
        </div>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button disabled={saving} onClick={() => void submit()}>{saving ? "Adding…" : "Add student"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

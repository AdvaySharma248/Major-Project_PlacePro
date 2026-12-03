"use client";

import { useEffect, useState } from "react";
import type { Batch } from "@/types";
import { useAppStore } from "@/lib/placepro/store";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function AddBatchDialog({ open, onOpenChange, onCreated }: {
  open: boolean; onOpenChange: (open: boolean) => void; onCreated?: (batch: Batch) => void;
}) {
  const addBatch = useAppStore((state) => state.addBatch);
  const year = new Date().getFullYear();
  const [name, setName] = useState("");
  const [startYear, setStartYear] = useState(String(year));
  const [endYear, setEndYear] = useState(String(year + 4));
  const [sections, setSections] = useState("A, B");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(""); setStartYear(String(year)); setEndYear(String(year + 4)); setSections("A, B"); setError("");
  }, [open, year]);

  async function submit() {
    const start = Number(startYear);
    const end = Number(endYear);
    const parsedSections = sections.split(",").map((value) => value.trim()).filter(Boolean);
    if (!name.trim()) return setError("Batch name is required.");
    if (!Number.isInteger(start) || !Number.isInteger(end) || end <= start || end - start > 8) return setError("Enter a valid academic year range.");
    if (!parsedSections.length) return setError("Enter at least one section.");
    if (new Set(parsedSections.map((value) => value.toLowerCase())).size !== parsedSections.length) return setError("Duplicate section names are not allowed.");
    if (parsedSections.some((value) => !/^[A-Za-z0-9][A-Za-z0-9 _-]{0,19}$/.test(value))) return setError("Use valid section names separated by commas.");
    setSaving(true); setError("");
    try {
      const batch = await addBatch({ name: name.trim(), startYear: start, endYear: end, sections: parsedSections });
      onCreated?.(batch);
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to create this batch.");
    } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add Batch</DialogTitle>
          <DialogDescription>The new batch and its sections will be assigned to your trainer account.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="batch-name">Batch name</Label>
            <Input id="batch-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="2026–2030 CSE" /></div>
          <div className="space-y-1.5"><Label htmlFor="start-year">Starting academic year</Label>
            <Input id="start-year" type="number" value={startYear} onChange={(event) => setStartYear(event.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="end-year">Ending academic year</Label>
            <Input id="end-year" type="number" value={endYear} onChange={(event) => setEndYear(event.target.value)} /></div>
          <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="batch-sections">Sections</Label>
            <Input id="batch-sections" value={sections} onChange={(event) => setSections(event.target.value)} placeholder="A, B, C, D" />
            <p className="text-xs text-muted-foreground">Enter comma-separated section names.</p></div>
        </div>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={saving} onClick={() => void submit()}>{saving ? "Creating…" : "Create batch"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

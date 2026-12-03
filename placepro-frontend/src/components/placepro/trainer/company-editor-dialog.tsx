"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { Company, CompanyCriterion } from "@/types";
import { useAppStore } from "@/lib/placepro/store";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

type Draft = { name: string; role: string; minCgpa: number; eligibleBatchIds: string[]; criteria: CompanyCriterion[] };
const blank: Draft = { name: "", role: "", minCgpa: 6, eligibleBatchIds: [], criteria: [] };

export function CompanyEditorDialog({ open, company, onOpenChange, onSaved }: {
  open: boolean; company?: Company; onOpenChange: (open: boolean) => void; onSaved: (company: Company) => void;
}) {
  const skills = useAppStore((state) => state.skills);
  const batches = useAppStore((state) => state.batches);
  const addCompany = useAppStore((state) => state.addCompany);
  const updateCompany = useAppStore((state) => state.updateCompany);
  const numericSkills = useMemo(() => skills.filter((skill) => skill.active && skill.parameterType === "numeric"), [skills]);
  const [draft, setDraft] = useState<Draft>(blank);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setDraft(company ? {
      name: company.name, role: company.role, minCgpa: company.minCgpa,
      eligibleBatchIds: [...(company.eligibleBatchIds ?? [])],
      criteria: company.criteria.map((criterion) => ({ ...criterion })),
    } : { ...blank, eligibleBatchIds: batches[0] ? [batches[0].id] : [] });
    setError("");
  }, [open, company, batches]);

  const updateCriterion = (index: number, patch: Partial<CompanyCriterion>) =>
    setDraft((value) => ({ ...value, criteria: value.criteria.map((criterion, i) => i === index ? { ...criterion, ...patch } : criterion) }));

  async function save() {
    if (!draft.name.trim() || !draft.role.trim()) return setError("Company name and job role are required.");
    if (!draft.eligibleBatchIds.length) return setError("Select at least one assigned batch.");
    if (draft.minCgpa < 0 || draft.minCgpa > 10) return setError("Minimum CGPA must be between 0 and 10.");
    if (new Set(draft.criteria.map((criterion) => criterion.skillId)).size !== draft.criteria.length) return setError("Each required skill can be selected only once.");
    setSaving(true); setError("");
    try {
      const payload = { ...draft, name: draft.name.trim(), role: draft.role.trim(), industry: "IT Services" };
      const saved = company ? await updateCompany(company.id, payload) : await addCompany(payload);
      onSaved(saved); onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to save company requirements.");
    } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{company ? "Edit requirements" : "Add company"}</DialogTitle>
          <DialogDescription>Configure basic eligibility requirements for your assigned batches.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5"><Label>Company name</Label><Input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></div>
          <div className="space-y-1.5"><Label>Job role</Label><Input value={draft.role} onChange={(event) => setDraft({ ...draft, role: event.target.value })} /></div>
          <div className="space-y-1.5"><Label>Minimum CGPA</Label><Input type="number" min={0} max={10} step={0.1} value={draft.minCgpa} onChange={(event) => setDraft({ ...draft, minCgpa: Number(event.target.value) })} /></div>
          <div className="space-y-2 sm:col-span-2">
            <Label>Eligible batches</Label>
            <div className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-2">
              {batches.map((batch) => (
                <label key={batch.id} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={draft.eligibleBatchIds.includes(batch.id)} onCheckedChange={(checked) => setDraft((value) => ({
                    ...value, eligibleBatchIds: checked ? [...value.eligibleBatchIds, batch.id] : value.eligibleBatchIds.filter((id) => id !== batch.id),
                  }))} />
                  {batch.name}
                </label>
              ))}
            </div>
          </div>
          <div className="space-y-2 sm:col-span-2">
            <div className="flex items-center justify-between"><Label>Required skills</Label>
              <Button type="button" size="sm" variant="outline" disabled={!numericSkills.length} onClick={() => setDraft((value) => ({
                ...value, criteria: [...value.criteria, { skillId: numericSkills[0].id, minCutoff: 60, weightage: 1, mandatory: false }],
              }))}><Plus className="size-4" />Add skill</Button>
            </div>
            {draft.criteria.map((criterion, index) => (
              <div key={index} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[1fr_6rem_6rem_6rem_2rem]">
                <Select value={criterion.skillId} onValueChange={(skillId) => updateCriterion(index, { skillId })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>
                  {numericSkills.map((skill) => <SelectItem key={skill.id} value={skill.id}>{skill.name}</SelectItem>)}
                </SelectContent></Select>
                <Input aria-label="Skill cutoff" type="number" min={0} max={100} value={criterion.minCutoff} onChange={(event) => updateCriterion(index, { minCutoff: Number(event.target.value) })} />
                <Input aria-label="Skill weight" type="number" min={0} max={100} value={Math.round(criterion.weightage * 100)} onChange={(event) => updateCriterion(index, { weightage: Number(event.target.value) / 100 })} />
                <label className="flex items-center justify-center gap-2 text-xs"><Switch checked={criterion.mandatory} onCheckedChange={(mandatory) => updateCriterion(index, { mandatory })} />Required</label>
                <Button type="button" size="icon" variant="ghost" aria-label="Remove skill" onClick={() => setDraft((value) => ({ ...value, criteria: value.criteria.filter((_, i) => i !== index) }))}><Trash2 className="size-4" /></Button>
              </div>
            ))}
          </div>
        </div>
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save requirements"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

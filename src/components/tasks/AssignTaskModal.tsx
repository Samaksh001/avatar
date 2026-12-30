import React, { useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { taskRepo } from '../../data/repositories/taskRepo';
import { PeoplePicker } from '../people/PeoplePicker';
import { indiaIsoDate } from '../../utils/indiaDate';
import { taskFirmFor } from '../../utils/taskFirm';

function defaultDueDate(daysAhead = 7) {
  return indiaIsoDate(Date.now() + daysAhead * 86_400_000);
}

export function AssignTaskModal({ firm, defaultTitle, defaultTaskType, targetProductName, targetRetailerLedgerName, defaultNotes, dueInDays = 7, heading = 'Assign Task', onClose, onCreated }: {
  firm: string; defaultTitle: string; defaultTaskType: string; targetProductName?: string; targetRetailerLedgerName?: string; defaultNotes?: string;
  dueInDays?: number; heading?: string;
  onClose: () => void; onCreated: () => void;
}) {
  const { data: assigneesData } = useAsync(() => taskRepo.assignees(), []);
  const { data: typesData } = useAsync(() => taskRepo.types(), []);
  const [title, setTitle] = useState(defaultTitle);
  const [taskType, setTaskType] = useState(defaultTaskType);
  const [assignedToUserId, setAssignedToUserId] = useState<number | ''>('');
  const [dueDate, setDueDate] = useState(defaultDueDate(dueInDays));
  const [notes, setNotes] = useState(defaultNotes || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const assignees = assigneesData?.rows || [];
  const firmMissing = !firm || firm === '__combined__';
  const submit = async () => {
    setError(null);
    if (firmMissing) { setError('Choose a company at the top first'); return; }
    if (!assignedToUserId) { setError('Pick who gets this task'); return; }
    setSaving(true);
    try {
      const assignee = assignees.find((a) => a.id === assignedToUserId);
      const r = await taskRepo.create({
        title, taskType, firm: taskFirmFor(firm, assignee), assignedToUserId: Number(assignedToUserId), assignedToName: assignee?.name,
        targetProductName, targetRetailerLedgerName, dueDate, notes: notes || undefined,
      });
      if (r.ok === false) { setError(r.error || 'Could not give the task.'); return; }
      onCreated(); onClose();
    } catch (e: any) { setError(e.message || 'Could not give the task.'); }
    finally { setSaving(false); }
  };
  const types = typesData?.types || [defaultTaskType];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div className="w-full max-w-sm rounded-xl bg-[var(--surface)] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-3 text-sm font-semibold">{heading}</h3>
        {firmMissing && <div className="mb-2 rounded bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">Tasks belong to one company. Choose it in the company box at the top.</div>}
        {error && <div className="mb-2 rounded bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</div>}
        <div className="space-y-2">
          <label className="block text-xs">Title<input className="input mt-1 block w-full" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="block text-xs">Task Type
            <select className="input mt-1 block w-full" value={taskType} onChange={(e) => setTaskType(e.target.value)}>
              {(types.includes(defaultTaskType) ? types : [defaultTaskType, ...types]).map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label className="block text-xs">Assign To
            <PeoplePicker className="mt-1" people={assignees} value={assignedToUserId || null} onChange={(id) => setAssignedToUserId(id || '')} listClassName="max-h-44" />
          </label>
          <label className="block text-xs">Due Date<input type="date" className="input mt-1 block w-full" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></label>
          <label className="block text-xs">Notes<textarea className="input mt-1 block w-full" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        </div>
        <div className="mt-3 flex justify-end gap-2"><button className="btn-outline text-xs" onClick={onClose}>Cancel</button><button className="btn-primary text-xs" disabled={saving || firmMissing} onClick={submit}>{saving ? 'Assigning…' : 'Assign task'}</button></div>
      </div>
    </div>
  );
}

export function telHref(phone: string | null | undefined): string {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  return digits.replace(/\D/g, '').length >= 10 ? `tel:${digits}` : '';
}
export function waHref(phone: string | null | undefined, text: string): string {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.length === 10) d = '91' + d;
  if (d.length < 12) return '';
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}
export function shop360Href(firm: string, ledgerName: string, tab?: string): string {
  const bytes = new TextEncoder().encode(`${firm}::${ledgerName}`);
  let binary = '';
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  const id = btoa(binary).split('+').join('-').split('/').join('_').replace(/=+$/, '');
  return `/retailer-360/${encodeURIComponent(id)}${tab ? `?tab=${encodeURIComponent(tab)}` : ''}`;
}

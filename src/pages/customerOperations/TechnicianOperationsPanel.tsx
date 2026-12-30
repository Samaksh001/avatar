import React, { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { serviceApi as api, techniciansFor, useServiceRights } from './serviceBits';
import { TableSkeleton } from '../../components/common/States';
import { Banner, Chip } from './OpsUI';

type Row = Record<string, any>;
type Draft = { diagnosis: string; resolutionNotes: string; revisitAt: string; rating: string; note: string; code: string };

const emptyDraft = (): Draft => ({ diagnosis: '', resolutionNotes: '', revisitAt: '', rating: '5', note: '', code: '' });
const finalComplaint = (status: string) => ['Closed', 'Cancelled', 'Rejected'].includes(status);

export default function TechnicianOperationsPanel({ firm, centres, complaints, onChanged }: { firm: string; centres: Row[]; complaints: Row[]; onChanged?: () => void | Promise<void> }) {
  const { admin, manage } = useServiceRights();
  const [technicians, setTechnicians] = useState<Row[]>([]);
  const [visits, setVisits] = useState<Row[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [technician, setTechnician] = useState({ name: '', phone: '', serviceCentreId: '', areas: '', skills: '' });
  const [assignment, setAssignment] = useState({ complaintId: '', technicianId: '', note: '' });
  const [visit, setVisit] = useState({ complaintId: '', technicianId: '', scheduledAt: '' });

  const load = useCallback(async () => {
    if (!firm || firm === '__combined__') { setLoading(false); return; }
    setLoading(true);
    try {
      const [technicianResult, visitResult] = await Promise.all([
        api(`/technicians?firm=${encodeURIComponent(firm)}`),
        api(`/service-visits?firm=${encodeURIComponent(firm)}`),
      ]);
      setTechnicians(technicianResult.rows || []);
      setVisits(visitResult.rows || []);
      setError('');
    } catch (e: any) {
      setError(e.message);
    } finally { setLoading(false); }
  }, [firm]);

  useEffect(() => { void load(); }, [load]);

  const assignedComplaints = useMemo(
    () => complaints.filter((row) => row.technician_id && !finalComplaint(row.status)),
    [complaints],
  );

  const refresh = async (message: string) => {
    setNotice(message);
    setError('');
    await Promise.all([load(), Promise.resolve(onChanged?.())]);
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setBusy('create-technician');
    try {
      await api('/technicians', { method: 'POST', body: JSON.stringify({
        firm,
        ...technician,
        serviceCentreId: technician.serviceCentreId ? Number(technician.serviceCentreId) : null,
        areas: technician.areas.split(',').map((x) => x.trim()).filter(Boolean),
        skills: technician.skills.split(',').map((x) => x.trim()).filter(Boolean),
      }) });
      setTechnician({ name: '', phone: '', serviceCentreId: '', areas: '', skills: '' });
      await refresh('Technician added.');
    } catch (e: any) { setError(e.message); setNotice(''); } finally { setBusy(''); }
  };

  const assign = async (event: FormEvent) => {
    event.preventDefault();
    setBusy('assign');
    try {
      await api(`/complaints/${assignment.complaintId}/technician`, { method: 'POST', body: JSON.stringify({ firm, technicianId: Number(assignment.technicianId), note: assignment.note }) });
      setAssignment({ complaintId: '', technicianId: '', note: '' });
      await refresh('Technician assigned and the complaint is ready for a visit.');
    } catch (e: any) { setError(e.message); setNotice(''); } finally { setBusy(''); }
  };

  const schedule = async (event: FormEvent) => {
    event.preventDefault();
    setBusy('schedule');
    try {
      await api('/service-visits', { method: 'POST', body: JSON.stringify({ firm, complaintId: Number(visit.complaintId), technicianId: Number(visit.technicianId), scheduledAt: new Date(visit.scheduledAt).toISOString() }) });
      setVisit({ complaintId: '', technicianId: '', scheduledAt: '' });
      await refresh('Service visit scheduled.');
    } catch (e: any) { setError(e.message); setNotice(''); } finally { setBusy(''); }
  };

  const jobOf = (id: string) => complaints.find((row) => String(row.id) === id);
  const canTake = techniciansFor(technicians, jobOf(assignment.complaintId));
  const canVisit = techniciansFor(technicians, jobOf(visit.complaintId));
  const draftFor = (id: string | number) => drafts[String(id)] || emptyDraft();
  const patchDraft = (id: string | number, patch: Partial<Draft>) => setDrafts((current) => ({ ...current, [String(id)]: { ...draftFor(id), ...patch } }));

  const updateVisit = async (row: Row, status: string) => {
    const key = `visit-${row.id}-${status}`;
    const draft = draftFor(row.id);
    setBusy(key);
    try {
      await api(`/service-visits/${row.id}/status`, { method: 'POST', body: JSON.stringify({ firm, status, diagnosis: draft.diagnosis, resolutionNotes: draft.resolutionNotes, revisitAt: draft.revisitAt ? new Date(draft.revisitAt).toISOString() : undefined, scheduledAt: draft.revisitAt ? new Date(draft.revisitAt).toISOString() : undefined }) });
      await refresh(status === 'Completed' ? 'Visit completed; customer confirmation is now required.' : `Visit moved to ${status}.`);
    } catch (e: any) { setError(e.message); setNotice(''); } finally { setBusy(''); }
  };

  const confirmVisit = async (row: Row, confirmation: 'Confirmed' | 'Issue remains') => {
    const key = `confirm-${row.id}-${confirmation}`;
    const draft = draftFor(row.id);
    setBusy(key);
    try {
      await api(`/service-visits/${row.id}/confirmation`, { method: 'POST', body: JSON.stringify({ firm, confirmation, rating: draft.rating ? Number(draft.rating) : undefined, note: draft.note, happyCode: draft.code }) });
      await refresh(confirmation === 'Confirmed' ? 'Customer confirmation recorded and complaint closed.' : 'Issue remains recorded; complaint reopened for follow-up.');
    } catch (e: any) { setError(e.message); setNotice(''); } finally { setBusy(''); }
  };

  return <div className="space-y-5">
    <Banner error={error} notice={notice} />

    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      {loading ? <TableSkeleton rows={4} cols={4} /> : <div className="card overflow-hidden">
        <div className="border-b p-4" style={{ borderColor: 'var(--border)' }}><h2 className="font-semibold">Technician workload</h2><p className="mt-1 text-xs" style={{ color: 'var(--text-3)' }}>Who visits customers, where they work and how many jobs are open.</p></div>
        <div className="overflow-auto"><table className="w-full text-sm"><thead className="text-left text-xs uppercase tracking-wide" style={{ background: 'var(--surface-2)', color: 'var(--text-3)' }}><tr><th className="p-3">Technician</th><th className="p-3">Centre</th><th className="p-3">Skills / areas</th><th className="p-3">Open jobs</th></tr></thead><tbody>{technicians.length ? technicians.map((row, i) => <tr key={row.id} className="enter row-live border-t" style={{ borderColor: 'var(--border)', ['--enter-i' as any]: Math.min(i, 12) }}><td className="p-3 font-medium">{row.name}<div className="text-xs" style={{ color: 'var(--text-4)' }}>{row.phone || 'No phone'}</div></td><td className="p-3">{row.service_centre_name || 'Unassigned centre'}</td><td className="p-3">{(row.skills || []).join(', ') || '—'}<div className="text-xs" style={{ color: 'var(--text-4)' }}>{(row.areas || []).join(', ')}</div></td><td className="p-3"><Chip tone="accent">{row.open_jobs || 0}</Chip></td></tr>) : <tr><td colSpan={4} className="p-8 text-center" style={{ color: 'var(--text-4)' }}>No technicians added yet.</td></tr>}</tbody></table></div>
      </div>}

      {manage && <div className="space-y-4">
        <form className="card space-y-3 p-4" onSubmit={create}><h2 className="font-semibold">Add technician</h2><input required className="input w-full" maxLength={120} placeholder="Name" value={technician.name} onChange={(e) => setTechnician((current) => ({ ...current, name: e.target.value }))} /><input className="input w-full" inputMode="tel" maxLength={16} placeholder="Phone" value={technician.phone} onChange={(e) => setTechnician((current) => ({ ...current, phone: e.target.value }))} /><select className="input w-full" value={technician.serviceCentreId} onChange={(e) => setTechnician((current) => ({ ...current, serviceCentreId: e.target.value }))}><option value="">No fixed service centre</option>{centres.map((centre) => <option key={centre.id} value={centre.id}>{centre.ledger_name}</option>)}</select><input className="input w-full" placeholder="Skills (comma-separated)" value={technician.skills} onChange={(e) => setTechnician((current) => ({ ...current, skills: e.target.value }))} /><input className="input w-full" placeholder="Areas (comma-separated)" value={technician.areas} onChange={(e) => setTechnician((current) => ({ ...current, areas: e.target.value }))} /><button disabled={Boolean(busy)} className="btn-primary w-full justify-center">{busy === 'create-technician' ? 'Adding…' : 'Add technician'}</button></form>
        <form className="card space-y-3 p-4" onSubmit={assign}><h2 className="font-semibold">Assign job</h2><select required className="input w-full" value={assignment.complaintId} onChange={(e) => setAssignment((current) => ({ ...current, complaintId: e.target.value, technicianId: '' }))}><option value="">Select complaint</option>{complaints.filter((row) => !finalComplaint(row.status)).map((row) => <option key={row.id} value={row.id}>{row.legacy_reference || row.reference} — {row.customer_name || row.retailer_ledger_name}</option>)}</select><select required className="input w-full" value={assignment.technicianId} onChange={(e) => setAssignment((current) => ({ ...current, technicianId: e.target.value }))}><option value="">Select technician</option>{canTake.map((row) => <option key={row.id} value={row.id}>{row.name}{row.service_centre_name ? ` · ${row.service_centre_name}` : ''} ({row.open_jobs || 0} jobs)</option>)}</select>{assignment.complaintId && !canTake.length && <p className="text-xs" style={{ color: 'var(--text-3)' }}>No technician for this job’s centre yet. Add one above.</p>}<input className="input w-full" placeholder="Assignment note" value={assignment.note} onChange={(e) => setAssignment((current) => ({ ...current, note: e.target.value }))} /><button disabled={Boolean(busy)} className="btn-outline w-full justify-center">{busy === 'assign' ? 'Assigning…' : 'Assign technician'}</button></form>
        <form className="card space-y-3 p-4" onSubmit={schedule}><h2 className="font-semibold">Schedule visit</h2><select required className="input w-full" value={visit.complaintId} onChange={(e) => { const complaint = complaints.find((row) => String(row.id) === e.target.value); setVisit((current) => ({ ...current, complaintId: e.target.value, technicianId: complaint?.technician_id ? String(complaint.technician_id) : '' })); }}><option value="">Assigned complaint</option>{assignedComplaints.map((row) => <option key={row.id} value={row.id}>{row.legacy_reference || row.reference} — {row.assigned_technician}</option>)}</select><select required className="input w-full" value={visit.technicianId} onChange={(e) => setVisit((current) => ({ ...current, technicianId: e.target.value }))}><option value="">Assigned technician</option>{canVisit.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select><input required type="datetime-local" className="input w-full" value={visit.scheduledAt} onChange={(e) => setVisit((current) => ({ ...current, scheduledAt: e.target.value }))} /><button disabled={Boolean(busy)} className="btn-primary w-full justify-center">{busy === 'schedule' ? 'Scheduling…' : 'Schedule service visit'}</button></form>
      </div>}
    </div>

    <div className="card overflow-hidden">
      <div className="border-b p-4" style={{ borderColor: 'var(--border)' }}><h2 className="font-semibold">Visits</h2><p className="mt-1 text-xs" style={{ color: 'var(--text-3)' }}>A job closes after the visit is done and the customer gives the 4-digit code.</p></div>
      <div className="divide-y" style={{ borderColor: 'var(--border)' }}>{visits.length ? visits.map((row, i) => {
        const draft = draftFor(row.id);
        const over = finalComplaint(row.complaint_status);
        return <div key={row.id} className="enter grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(300px,1fr)]" style={{ ['--enter-i' as any]: Math.min(i, 12) }}>
          <div><div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{row.complaint_reference}</span><Chip>{row.status}</Chip>{over && <Chip>Complaint {String(row.complaint_status).toLowerCase()}</Chip>}{row.customer_confirmation !== 'Pending' && <Chip tone="ok">Customer: {row.customer_confirmation}</Chip>}</div><div className="mt-2 text-sm" style={{ color: 'var(--text-2)' }}>{row.customer_name || 'Customer'} · {row.product_name || 'Product'}</div><div className="mt-1 text-xs" style={{ color: 'var(--text-3)' }}>{row.technician_name} · {row.service_centre_name || 'No centre'} · {row.scheduled_at ? new Date(row.scheduled_at).toLocaleString() : 'Schedule pending'}</div>{row.diagnosis && <div className="mt-3 rounded p-2 text-xs" style={{ background: 'var(--surface-2)' }}><strong>Diagnosis:</strong> {row.diagnosis}</div>}{row.resolution_notes && <div className="mt-2 rounded p-2 text-xs" style={{ background: 'var(--surface-2)' }}><strong>Resolution:</strong> {row.resolution_notes}</div>}</div>
          {manage && <div className="space-y-2">
            {over && ['Scheduled', 'Started', 'Revisit Required'].includes(row.status) && <button disabled={Boolean(busy)} className="btn-outline" onClick={() => void updateVisit(row, 'Cancelled')}>Cancel visit</button>}
            {!over && row.status === 'Scheduled' && <div className="flex gap-2"><button disabled={Boolean(busy)} className="btn-primary" onClick={() => void updateVisit(row, 'Started')}>Start visit</button><button disabled={Boolean(busy)} className="btn-outline" onClick={() => void updateVisit(row, 'Cancelled')}>Cancel</button></div>}
            {!over && row.status === 'Started' && <><input className="input w-full" placeholder="Technician diagnosis" value={draft.diagnosis} onChange={(e) => patchDraft(row.id, { diagnosis: e.target.value })} /><textarea className="input min-h-20 w-full" placeholder="Work performed / resolution notes" value={draft.resolutionNotes} onChange={(e) => patchDraft(row.id, { resolutionNotes: e.target.value })} /><div className="flex flex-wrap gap-2"><button disabled={Boolean(busy) || !draft.resolutionNotes.trim()} className="btn-primary" onClick={() => void updateVisit(row, 'Completed')}>Complete visit</button><input type="datetime-local" className="input" value={draft.revisitAt} onChange={(e) => patchDraft(row.id, { revisitAt: e.target.value })} /><button disabled={Boolean(busy) || !draft.revisitAt} className="btn-outline" onClick={() => void updateVisit(row, 'Revisit Required')}>Require revisit</button></div></>}
            {!over && row.status === 'Revisit Required' && <div className="flex flex-wrap gap-2"><input required type="datetime-local" className="input" value={draft.revisitAt} onChange={(e) => patchDraft(row.id, { revisitAt: e.target.value })} /><button disabled={Boolean(busy) || !draft.revisitAt} className="btn-primary" onClick={() => void updateVisit(row, 'Scheduled')}>Reschedule</button></div>}
            {!over && row.status === 'Completed' && row.customer_confirmation === 'Pending' && <><div className="grid grid-cols-[100px_minmax(0,1fr)] gap-2"><select className="input" value={draft.rating} onChange={(e) => patchDraft(row.id, { rating: e.target.value })}>{[5,4,3,2,1].map((rating) => <option key={rating} value={rating}>{rating}/5</option>)}</select><input className="input" placeholder="Customer feedback / confirmation note" value={draft.note} onChange={(e) => patchDraft(row.id, { note: e.target.value })} /></div><input className="input w-full" inputMode="numeric" maxLength={8} placeholder={admin ? 'Customer’s 4-digit code. No code? Write why in the note above' : 'Customer’s 4-digit code'} value={draft.code} onChange={(e) => patchDraft(row.id, { code: e.target.value.replace(/\D/g, '').slice(0, 8) })} /><div className="flex flex-wrap gap-2"><button disabled={Boolean(busy) || (draft.code.length < 4 && !(admin && !draft.code && draft.note.trim()))} className="btn-primary" onClick={() => void confirmVisit(row, 'Confirmed')}>Confirm working & close</button><button disabled={Boolean(busy)} className="btn-outline" onClick={() => void confirmVisit(row, 'Issue remains')}>Issue remains</button></div></>}
            {row.customer_confirmation !== 'Pending' && <div className="text-sm" style={{ color: 'var(--text-3)' }}>Recorded customer rating: {row.customer_rating ? `${row.customer_rating}/5` : 'not provided'}</div>}
          </div>}
        </div>;
      }) : <div className="p-8 text-center" style={{ color: 'var(--text-4)' }}>No service visits scheduled yet.</div>}</div>
    </div>
  </div>;
}

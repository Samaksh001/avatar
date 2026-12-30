import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useApp } from '../../app/store';
import { AssignTaskModal, telHref, waHref, shop360Href } from '../../components/tasks/AssignTaskModal';

export interface GiveTaskSpec {
  title: string;
  taskType: string;
  shop?: string;
  product?: string;
  notes?: string;
  dueInDays?: number;
}

function GiveTaskModal({ spec, onClose, onCreated }: { spec: GiveTaskSpec; onClose: () => void; onCreated: () => void }) {
  const { firm } = useApp();
  return createPortal(
    <div onClick={(e) => e.stopPropagation()}>
      <AssignTaskModal
        firm={firm}
        heading="Give to salesman"
        defaultTitle={spec.title}
        defaultTaskType={spec.taskType}
        targetRetailerLedgerName={spec.shop}
        targetProductName={spec.product}
        defaultNotes={spec.notes}
        dueInDays={spec.dueInDays}
        onClose={onClose}
        onCreated={onCreated}
      />
    </div>,
    document.body,
  );
}

export function GiveTaskButton({ spec, label = 'Give to salesman', primary = false }: { spec: GiveTaskSpec; label?: string; primary?: boolean }) {
  const [open, setOpen] = useState(false);
  const [given, setGiven] = useState(false);
  return (
    <>
      <button
        type="button"
        className={`${primary ? 'btn-primary' : 'btn-outline'} whitespace-nowrap px-2 py-1 text-xs`}
        title={given ? 'A task was given for this row. Click to give another.' : undefined}
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
      >
        {given ? 'Given ✓' : label}
      </button>
      {open && <GiveTaskModal spec={spec} onClose={() => setOpen(false)} onCreated={() => setGiven(true)} />}
    </>
  );
}

export function ShopActionButtons({ firm, shop, phone, waText, task }: {
  firm: string; shop: string; phone?: string; waText?: string; task: GiveTaskSpec;
}) {
  const tel = telHref(phone);
  const wa = waText ? waHref(phone, waText) : '';
  return (
    <div className="flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      <Link to={shop360Href(firm, shop)} className="btn-outline whitespace-nowrap px-2 py-1 text-xs">Open shop</Link>
      {tel
        ? <a href={tel} className="btn-outline whitespace-nowrap px-2 py-1 text-xs">Call</a>
        : <span className="px-1 text-[11px] text-[var(--text-4)]" title="No phone number in Tally for this shop">No phone</span>}
      {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="btn-outline whitespace-nowrap px-2 py-1 text-xs">WhatsApp</a>}
      <GiveTaskButton spec={task} primary />
    </div>
  );
}

export function OneCompanyHint() {
  const { firm } = useApp();
  if (firm !== '__combined__') return null;
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
      You are on All Firms. Open shop and Call work; to give a task to a salesman, pick one company at the top.
    </div>
  );
}

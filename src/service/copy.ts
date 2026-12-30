import type { Complaint } from './api';

const has = (s: string | null | undefined) => !!s && !!s.trim() && !/^(n\/?a|na|none|-|\.|test)$/i.test(s.trim());
const date = (ms: number) => (ms ? new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const warrantyWord = (w: string) => (w === 'In Warranty' ? 'In warranty' : w === 'Out of Warranty' ? 'Out of warranty' : 'Not checked');

export interface CopyLook { productName: (c: Complaint) => string; centreName: (id: number | null) => string }

export function complaintText(c: Complaint, look: CopyLook, withCentre = true): string {
  const lines = [
    `*Complaint ${c.complaintNumber}*`,
    `Date: ${date(c.createdAt)}`,
    `Customer: ${has(c.customerName) ? c.customerName : 'No name'}`,
    has(c.customerMobile) ? `Mobile: ${c.customerMobile}` : '',
    [c.address, c.city].filter(has).length ? `Address: ${[c.address, c.city].filter(has).join(', ')}` : '',
    `Product: ${look.productName(c) || 'Not written'}`,
    has(c.serialNumber) ? `Serial: ${c.serialNumber}` : '',
    `Problem: ${has(c.issueDescription) ? c.issueDescription : 'Not written'}`,
    `Warranty: ${warrantyWord(c.warrantyStatus)}`,
    c.priority?.toLowerCase() === 'urgent' ? 'URGENT' : '',
    withCentre && c.assignedServiceCentreId ? `Centre: ${look.centreName(c.assignedServiceCentreId)}` : '',
    c.serviceFee != null && c.assignedServiceCentreId ? `Payout: ₹${Math.round(c.serviceFee).toLocaleString('en-IN')}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

export function centreText(centreName: string, list: Complaint[], look: CopyLook): string {
  const jobs = [...list].sort((a, b) => a.createdAt - b.createdAt);
  return [`*${centreName}: ${jobs.length} open complaint${jobs.length === 1 ? '' : 's'}*`, ...jobs.map((c, i) => `${i + 1}. ${complaintText(c, look, false)}`)].join('\n\n');
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch {  }
  try {
    const box = document.createElement('textarea');
    box.value = text;
    box.setAttribute('readonly', '');
    box.style.position = 'fixed';
    box.style.opacity = '0';
    document.body.appendChild(box);
    box.select();
    box.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(box);
    return ok;
  } catch {
    return false;
  }
}

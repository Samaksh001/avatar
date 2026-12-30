import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

export async function downloadOperationalDocument(firm: string, kind: string, entityId: number) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() };
  const generatedResponse = await fetch('/api/customer-operations/documents/generate', { method: 'POST', headers, body: JSON.stringify({ firm, kind, entityId }) });
  const generated = await generatedResponse.json().catch(() => ({}));
  if (!generatedResponse.ok || generated.ok === false) throw new Error(generated.error || 'Document generation failed');
  const downloadResponse = await fetch(`/api/customer-operations/documents/${generated.id}/download?firm=${encodeURIComponent(firm)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!downloadResponse.ok) throw new Error('Document download failed');
  const blob = await downloadResponse.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = generated.filename; document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  return generated;
}

export async function openEvidence(path: string, filename: string) {
  const tab = window.open('', '_blank');
  try {
    const token = getToken();
    const response = await fetch(`/api/customer-operations${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.error || 'Could not open this file.'); }
    const url = URL.createObjectURL(await response.blob());
    if (tab) tab.location.href = url;
    else { const link = document.createElement('a'); link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove(); }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) { tab?.close(); throw e; }
}

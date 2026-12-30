import React, { useState } from 'react';
import { openWhatsApp, shareFile } from '../../mobile/share';

export { fileSafe } from '../../utils/fileSafe';

export function SendButtons({ pdf, fileName, shareText, text, excel }: { pdf: () => Promise<Uint8Array>; fileName: string; shareText: string; text: () => string; excel?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  async function send() {
    setBusy(true); setNote('');
    try {
      const outcome = await shareFile(await pdf(), fileName, 'application/pdf', shareText);
      if (outcome === 'downloaded') setNote('The PDF is saved. Open WhatsApp, pick the contact and attach it.');
      else if (outcome === 'linked') setNote('WhatsApp opened with a link to the PDF. Pick the contact and send.');
      else if (outcome === 'unsupported') setNote('This phone could not share the PDF. Check the internet and try again, or send the text.');
    } catch (e: any) { setNote(`Could not make the PDF: ${String(e?.message || e)}`); }
    finally { setBusy(false); }
  }
  const quiet = 'min-h-11 flex-1 whitespace-nowrap rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13.5px] font-semibold text-[var(--accent-text)]';
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void send()} disabled={busy} className="min-h-11 flex-1 whitespace-nowrap rounded-[var(--r-md)] bg-[var(--accent)] px-3 text-[13.5px] font-semibold text-white disabled:opacity-60">{busy ? 'Making the PDF…' : 'Send PDF'}</button>
        <button type="button" onClick={() => openWhatsApp(null, text())} className={quiet}>Send as text</button>
        {excel && <button type="button" onClick={excel} className={quiet}>Excel</button>}
      </div>
      {note && <div role="status" className="mt-1.5 px-1 text-[12px] text-[var(--text-3)]">{note}</div>}
    </div>
  );
}

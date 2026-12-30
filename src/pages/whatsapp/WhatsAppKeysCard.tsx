import React, { useEffect, useState } from 'react';
import { useAuth } from '../../app/useAuth';
import { whatsappRepo, type WaKeyForm } from '../../data/repositories/whatsappRepo';

type Field = 'phoneNumberId' | 'wabaId' | 'appId' | 'accessToken' | 'appSecret' | 'verifyToken';
const FIELDS: { id: Field; label: string; where: string; secret?: boolean }[] = [
  { id: 'phoneNumberId', label: 'Phone number ID', where: 'WhatsApp, API Setup. A long number under your phone number.' },
  { id: 'wabaId', label: 'WhatsApp Business account ID', where: 'Same page, next to the Phone number ID.' },
  { id: 'appId', label: 'App ID', where: 'App settings, Basic. At the top.' },
  { id: 'appSecret', label: 'App secret', where: 'App settings, Basic. Press Show next to App secret.', secret: true },
  { id: 'accessToken', label: 'Permanent access token', where: 'Meta Business settings, System users, Generate token. Pick the WhatsApp permissions and “never expires”. The 24-hour token on API Setup stops working the next day.', secret: true },
  { id: 'verifyToken', label: 'Verify token', where: 'A word you choose yourself. Type the same one in Meta with the webhook address.', secret: true },
];
const EMPTY = Object.fromEntries(FIELDS.map((f) => [f.id, ''])) as Record<Field, string>;
const makeToken = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Where an Admin types the WhatsApp keys. Saved secrets are never sent back to this page. */
export function WhatsAppKeysCard() {
  const { user } = useAuth();
  const admin = user?.role === 'Admin';
  const [form, setForm] = useState<WaKeyForm | null>(null);
  const [v, setV] = useState(EMPTY);
  const [open, setOpen] = useState(false);
  const [showVerify, setShowVerify] = useState(false);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const take = (f: WaKeyForm) => { setForm(f); setV({ ...EMPTY, phoneNumberId: f.phoneNumberId, wabaId: f.wabaId, appId: f.appId }); setOpen(!f.on); setShowVerify(false); };
  useEffect(() => { if (admin) whatsappRepo.keys().then(take).catch((e) => setNote(e.message)); }, [admin]);
  if (!admin) return null;
  if (!form) return note ? <p className="text-sm text-[var(--bad)]">{note}</p> : null;
  const run = async (what: string, fn: () => Promise<string>) => {
    setBusy(what); setNote('');
    try { setNote(await fn()); } catch (e: any) { setNote(e?.message || 'It did not work. Try again.'); } finally { setBusy(''); }
  };
  const check = () => run('check', async () => {
    const r = await whatsappRepo.checkLink();
    if (r.skipped) return r.skipped;
    return r.problems?.length ? r.problems.map((p) => p.text).join(' ') : 'WhatsApp accepted the keys.';
  });
  return (
    <section className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h3 className="font-semibold">Connect WhatsApp</h3>
          <p className="text-xs text-[var(--text-3)]">{form.on ? 'Keys are saved.' : 'Not connected. You need a Meta app with WhatsApp added (developers.facebook.com).'}</p>
        </div>
        {form.on && <button className="btn-outline text-xs" disabled={!!busy} onClick={check}>{busy === 'check' ? 'Checking…' : 'Check the keys'}</button>}
        {!form.fromServer && <button className="btn-ghost text-xs" onClick={() => setOpen((x) => !x)}>{open ? 'Close' : 'Change keys'}</button>}
      </div>
      {form.configError && <p className="text-sm text-[var(--bad)]">{form.configError}</p>}
      {form.fromServer && <p className="text-sm text-[var(--text-3)]">The keys are set on the server itself, so they cannot be changed here.</p>}
      {open && !form.fromServer && (
        <form autoComplete="off" className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run('save', async () => { take(await whatsappRepo.saveKeys(v)); return 'Keys saved. Press “Check the keys” to try them.'; }); }}>
          {FIELDS.map((f) => {
            const saved = f.secret && form.saved[f.id as 'accessToken'];
            return (
              <div key={f.id}>
                <label className="label" htmlFor={`wa-${f.id}`}>{f.label}</label>
                <div className="mt-1 flex gap-2">
                  <input id={`wa-${f.id}`} className="input w-full" type={f.secret && !(f.id === 'verifyToken' && showVerify) ? 'password' : 'text'} autoComplete={f.secret ? 'new-password' : 'off'} inputMode={f.secret ? undefined : 'numeric'}
                    placeholder={saved ? 'Saved. Paste only to change it' : ''} value={v[f.id]} onChange={(e) => setV({ ...v, [f.id]: e.target.value })} />
                  {f.id === 'verifyToken' && <button type="button" className="btn-outline shrink-0 text-xs" onClick={() => { setV({ ...v, verifyToken: makeToken() }); setShowVerify(true); }}>Make one</button>}
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-4)]">{f.id === 'verifyToken' && showVerify ? 'Copy it now for Meta. After saving it is not shown again.' : f.where}</p>
              </div>
            );
          })}
          <div className="flex gap-2">
            <button className="btn-primary text-sm" type="submit" disabled={!!busy}>{busy === 'save' ? 'Saving…' : 'Save keys'}</button>
            {(form.on || form.configError) && <button type="button" className="btn-ghost text-sm" disabled={!!busy} onClick={() => { if (window.confirm('Remove all WhatsApp keys? The app stops sending and receiving WhatsApp messages.')) void run('remove', async () => { take(await whatsappRepo.saveKeys({ remove: true })); return 'Keys removed.'; }); }}>Remove keys</button>}
          </div>
        </form>
      )}
      <div>
        <label className="label" htmlFor="wa-hook">Webhook address, so shop messages come in</label>
        {form.webhookUrl ? (
          <div className="mt-1 flex gap-2">
            <input id="wa-hook" className="input w-full font-mono text-xs" readOnly value={form.webhookUrl} onFocus={(e) => e.target.select()} />
            <button className="btn-outline shrink-0 text-xs" onClick={() => { void navigator.clipboard?.writeText(form.webhookUrl); setNote('Address copied.'); }}>Copy</button>
          </div>
        ) : <p className="mt-1 text-sm text-[var(--text-3)]">{form.webhookNote}</p>}
        <p className="mt-1 text-xs text-[var(--text-4)]">In Meta: WhatsApp, Configuration, Edit. Paste this address and your verify token, then tick “messages”.</p>
      </div>
      {note && <p className="text-sm text-[var(--text-2)]" role="status">{note}</p>}
    </section>
  );
}

import React, { useState } from 'react';
import { useAuth } from '../app/useAuth';

/** Shown until the password that comes with the app is replaced. The server opens nothing else before that. */
export function FirstPasswordPage() {
  const { user, changePassword, logout } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== again) { setError('The two new passwords are not the same.'); return; }
    setBusy(true); setError(null);
    try { await changePassword(current, next); } catch (err: any) { setError(err?.message || 'Not saved. Try again.'); } finally { setBusy(false); }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-[var(--bg)] p-6">
      <form onSubmit={submit} className="card w-full max-w-sm p-8">
        <h1 className="text-lg font-bold text-[var(--text)]">Set your own password</h1>
        <p className="mb-5 mt-1 text-sm text-[var(--text-3)]">The first password is printed in the guide, so anybody can know it. Choose a new one to open the app.</p>
        <input type="text" className="hidden" autoComplete="username" value={user?.username || ''} readOnly tabIndex={-1} />
        <label className="label" htmlFor="pw-now">Password now</label>
        <input id="pw-now" className="input mb-3 mt-1 w-full" type="password" autoFocus value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
        <label className="label" htmlFor="pw-new">New password</label>
        <input id="pw-new" className="input mb-3 mt-1 w-full" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
        <label className="label" htmlFor="pw-again">New password again</label>
        <input id="pw-again" className="input mt-1 w-full" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
        {error && <p className="mt-2 text-sm text-[var(--bad)]" role="alert">{error}</p>}
        <button className="btn-primary mt-5 w-full justify-center" type="submit" disabled={busy || !current || !next || !again}>{busy ? 'Saving…' : 'Save and open the app'}</button>
        <button className="btn-ghost mt-2 w-full justify-center text-sm" type="button" onClick={() => void logout()}>Sign out</button>
      </form>
    </div>
  );
}

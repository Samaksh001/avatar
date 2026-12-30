import React, { useState } from 'react';
import { useAuth } from '../app/useAuth';
import { BooksLoadingNote } from '../components/books/BooksLoadingNote';
import { AppMark, useAppName } from '../components/brand/AppMark';

export function LoginPage() {
  const appName = useAppName();
  const login = useAuth((s) => s.login);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const res = await login(username.trim(), password);
      if (!res.ok) setError(res.error || 'Login failed');
    } catch (e) { setError(e instanceof TypeError ? 'Could not reach the server. Try again.' : (e as Error).message || 'Login failed'); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-[var(--bg)] p-6">
      <form onSubmit={submit} className="card w-full max-w-sm p-8">
        <div className="mb-6 flex items-center gap-3">
          <AppMark className="h-11 w-11 rounded-xl text-lg" />
          <div>
            <h1 translate="no" className="break-words text-lg font-bold text-[var(--text)]">{appName}</h1>
            <p className="text-sm text-[var(--text-4)]">Sign in to continue</p>
          </div>
        </div>

        <BooksLoadingNote className="mb-4" />
        <label className="label">Username</label>
        <input className="input mt-1 mb-3 w-full" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />

        <label className="label">Password</label>
        <input className="input mt-1 mb-1 w-full" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        <details className="mt-2 text-xs text-[var(--text-4)]"><summary className="cursor-pointer">First time here, or password forgotten?</summary><p className="mt-1">The very first login is written in the guide and in the window where the app was started. You set your own password right after it. Staff: ask your Admin for a new password.</p></details>

        {error && <p className="mt-2 text-sm text-red-500">{error}</p>}

        <button className="btn-primary mt-5 w-full justify-center" type="submit" disabled={busy || !username || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
        { }
      </form>
    </div>
  );
}

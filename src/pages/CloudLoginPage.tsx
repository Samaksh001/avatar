import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useCloudAuth } from '../app/useCloudAuth';
import { AppMark, useAppName } from '../components/brand/AppMark';


function Shell({ children, subtitle }: { children: React.ReactNode; subtitle: string }) {
  const appName = useAppName();
  return (
    <div className="grid min-h-screen place-items-center bg-[var(--bg)] p-6">
      <div className="card w-full max-w-sm p-8">
        <div className="mb-6 flex items-center gap-3">
          <AppMark className="h-11 w-11 rounded-xl text-lg" />
          <div>
            <h1 translate="no" className="break-words text-lg font-bold text-[var(--text)]">{appName}</h1>
            <p className="text-sm text-[var(--text-4)]">{subtitle}</p>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

function CredentialsStep() {
  const submitLogin = useCloudAuth((s) => s.submitLogin);
  const busy = useCloudAuth((s) => s.busy);
  const error = useCloudAuth((s) => s.error);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    submitLogin('', email, password);
  };

  return (
    <Shell subtitle="Sign in to your cloud workspace">
      <form onSubmit={submit}>
        <label className="label">Email or username</label>
        <input className="input mt-1 mb-3 w-full" type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />

        <label className="label">Password</label>
        <input className="input mt-1 mb-1 w-full" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />

        {error && <p className="mt-2 text-sm text-red-500">{error}</p>}

        <button className="btn-primary mt-5 w-full" type="submit" disabled={busy || !email.trim() || !password}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </Shell>
  );
}

function MfaEnrollStep() {
  const submitMfaEnroll = useCloudAuth((s) => s.submitMfaEnroll);
  const busy = useCloudAuth((s) => s.busy);
  const error = useCloudAuth((s) => s.error);
  const secret = useCloudAuth((s) => s.mfaEnrollSecret);
  const otpauthUrl = useCloudAuth((s) => s.mfaEnrollOtpauthUrl);
  const [code, setCode] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!otpauthUrl) { setQrDataUrl(null); return; }
    let cancelled = false;
    QRCode.toDataURL(otpauthUrl, { width: 220, margin: 1 }).then((url) => { if (!cancelled) setQrDataUrl(url); }).catch(() => { if (!cancelled) setQrDataUrl(null); });
    return () => { cancelled = true; };
  }, [otpauthUrl]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.trim().length !== 6) return;
    submitMfaEnroll(code);
  };

  return (
    <Shell subtitle="Set up two-factor authentication">
      <p className="mb-3 text-sm text-[var(--text-3)]">
        This is a new account. Add it to an authenticator app (Google Authenticator, 1Password, Authy…), then enter the 6-digit code it shows.
      </p>
      <div className="mb-4 rounded-lg bg-[var(--surface-3)] p-3 text-xs">
        {qrDataUrl && (
          <div className="mb-3 flex flex-col items-center gap-1">
            <img src={qrDataUrl} alt="Scan with your authenticator app" width={180} height={180} className="rounded-md bg-white p-2" />
            <span className="text-[var(--text-4)]">Scan with your authenticator app's camera</span>
          </div>
        )}
        <div className="mb-1 text-[var(--text-4)]">Or enter this key manually</div>
        <code className="break-all font-mono text-[var(--text)]">{secret}</code>
      </div>
      <form onSubmit={submit}>
        <label className="label">6-digit code</label>
        <input
          className="input mt-1 mb-1 w-full tracking-widest"
          inputMode="numeric"
          maxLength={6}
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        />
        {error && <p className="mt-2 text-sm text-red-500">{error}</p>}
        <button className="btn-primary mt-5 w-full" type="submit" disabled={busy || code.trim().length !== 6}>
          {busy ? 'Verifying…' : 'Enable & continue'}
        </button>
      </form>
    </Shell>
  );
}

function MfaVerifyStep() {
  const submitMfaVerify = useCloudAuth((s) => s.submitMfaVerify);
  const busy = useCloudAuth((s) => s.busy);
  const error = useCloudAuth((s) => s.error);
  const [code, setCode] = useState('');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.trim().length !== 6) return;
    submitMfaVerify(code);
  };

  return (
    <Shell subtitle="Enter your authenticator code">
      <form onSubmit={submit}>
        <label className="label">6-digit code</label>
        <input
          className="input mt-1 mb-1 w-full tracking-widest"
          inputMode="numeric"
          maxLength={6}
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        />
        {error && <p className="mt-2 text-sm text-red-500">{error}</p>}
        <button className="btn-primary mt-5 w-full" type="submit" disabled={busy || code.trim().length !== 6}>
          {busy ? 'Verifying…' : 'Verify'}
        </button>
      </form>
    </Shell>
  );
}

export function CloudLoginPage() {
  const phase = useCloudAuth((s) => s.phase);
  if (phase === 'checking') {
    return (
      <div className="grid h-screen place-items-center">
        <p className="text-sm text-[var(--text-4)]">Checking session…</p>
      </div>
    );
  }
  if (phase === 'mfa-enroll') return <MfaEnrollStep />;
  if (phase === 'mfa-verify') return <MfaVerifyStep />;
  return <CredentialsStep />;
}

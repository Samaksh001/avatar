import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Account } from './api';
import { useLang } from './lang';
import { useElectrical, useWord } from '../app/company';

const Arrow = () => <span aria-hidden className="text-[var(--text-4)]">→</span>;
const ROW = 'flex min-h-[54px] w-full items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3 text-left text-[14.5px] font-semibold last:border-b-0 active:bg-[var(--surface-3)]';
const CARD = 'overflow-hidden rounded-[var(--r-xl)] border border-[var(--border)] bg-[var(--surface)]';

export function SettingsScreen({ account, onSignOut }: { account: Account | null; onSignOut: () => void }) {
  const { t, hindi, setLang } = useLang();
  const [sure, setSure] = useState(false);
  const word = useWord(), electrical = useElectrical();
  return (
    <div className="space-y-4">
      {account && <div className={`${CARD} px-4 py-3.5`}>
        <div className="text-[12.5px] text-[var(--text-3)]">{t('Signed in as')}</div>
        <div className="text-[16px] font-bold leading-snug">{account.shop.replace(/^\d+\s+/, '')}</div>
      </div>}
      <div className={CARD}>
        <div className="flex min-h-[54px] items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5">
          <span className="text-[14.5px] font-semibold">{t('Language')}</span>
          <div className="flex gap-1 rounded-full bg-[var(--surface-3)] p-1" role="group" aria-label={t('Language')}>
            {([['en', 'English'], ['hi', 'हिंदी']] as const).map(([k, name]) => (
              <button key={k} type="button" aria-pressed={hindi === (k === 'hi')} onClick={() => setLang(k)}
                className={`min-h-9 rounded-full px-4 text-[13px] font-bold ${hindi === (k === 'hi') ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-2)]'}`}>{name}</button>
            ))}
          </div>
        </div>
        <Link to="/r/profile" className={ROW}>{t('My shop details')}<Arrow /></Link>
        <Link to="/r/help" className={ROW}>{t('Complaints & warranty')}<Arrow /></Link>
        <Link to="/r/chat" className={ROW}>{t('Chat with Avatar')}<Arrow /></Link>
      </div>
      <div className={CARD}>
        {electrical && <a href="/start?switch=1" className={ROW}>{word(t('Shop or electrician? Switch app'))}<Arrow /></a>}
        <a href="/privacy" className={ROW}>{t('Privacy policy')}<Arrow /></a>
        <a href="/delete-account" className={ROW}>{t('Delete my account')}<Arrow /></a>
      </div>
      {!sure ? (
        <button type="button" onClick={() => setSure(true)} className="min-h-12 w-full rounded-full border border-[var(--bad)] bg-[var(--surface)] text-[15px] font-bold text-[var(--bad)]">{t('Log out')}</button>
      ) : (
        <div className={`${CARD} p-4`} role="alertdialog" aria-label={t('Log out of this phone?')}>
          <div className="text-[15px] font-bold">{t('Log out of this phone?')}</div>
          <div className="mt-0.5 text-[13px] text-[var(--text-3)]">{t('You will need your login and password to come back.')}</div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setSure(false)} className="min-h-11 rounded-full border border-[var(--border)] text-[14px] font-bold">{t('Stay')}</button>
            <button type="button" onClick={onSignOut} className="min-h-11 rounded-full bg-[var(--bad)] text-[14px] font-bold text-white">{t('Log out')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

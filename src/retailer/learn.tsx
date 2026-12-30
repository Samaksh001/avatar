import React, { useMemo, useRef, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyState, InlineError, MCard, SearchBar, SectionTitle, Skeleton } from '../mobile/ui';
import { api, type Learn, type LearnAnswer } from './api';
import { useLang } from './lang';
import { LangToggle, LetterTile, loadLearn, SafeImg, useLoad, type SignedOutFn } from './shared';
import { TOOLS, ToolPanel } from './tools';

const GLOSS: Record<string, string> = {
  pankha: 'fan', 'पंखा': 'fan', 'पंखे': 'fan', taar: 'wire', tar: 'wire', 'तार': 'wire', bijli: 'electric', 'बिजली': 'electric',
  batti: 'light', 'बत्ती': 'light', 'लाइट': 'light', 'बल्ब': 'bulb', arthing: 'earthing', 'अर्थिंग': 'earthing',
  'स्विच': 'switch', 'सॉकेट': 'socket', 'एमसीबी': 'mcb', karant: 'current', 'करंट': 'current', jhatka: 'shock', 'झटका': 'shock',
  'वायरिंग': 'wiring', 'इन्वर्टर': 'inverter', 'मोटर': 'motor', 'वोल्टेज': 'voltage', 'गीज़र': 'geyser', 'गीजर': 'geyser',
  'कूलर': 'cooler', kamra: 'room', 'कमरा': 'room', chhat: 'ceiling', 'छत': 'ceiling', garam: 'heat', 'गरम': 'heat',
};
const firstLine = (text: string) => { const s = (text || '').split(/(?<=[।.?!])\s/)[0].trim(); return s.length > 110 ? `${s.slice(0, 107)}…` : s; };

function AnswerCard({ a, learn }: { a: LearnAnswer; learn: Learn }) {
  const { hindi, t } = useLang();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const fams = (a.fams || []).map((s) => learn.families.find((f) => f.slug === s)).filter(Boolean) as Learn['families'];
  return (
    <div className="border-b border-[var(--border)] last:border-b-0">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-start justify-between gap-3 px-3 py-3 text-left">
        <span className="min-w-0">
          <span className="block text-[14px] font-semibold leading-snug">{a.q}</span>
          {hindi && a.hi && !open && <span className="mt-0.5 block text-[12.5px] leading-snug text-[var(--text-3)]">{firstLine(a.hi)}</span>}
        </span>
        <span className="shrink-0 text-[18px] leading-none text-[var(--text-4)]">{open ? '−' : '+'}</span>
      </button>
      {open && (
        <div className="space-y-2.5 px-3 pb-3">
          <p className="text-[14px] leading-relaxed text-[var(--text-2)]">{hindi && a.hi ? a.hi : a.a}</p>
          {a.std && <div className="text-[11.5px] text-[var(--text-4)]">{t('Standard')}: {a.std}</div>}
          {fams.length > 0 && (
            <div className="flex gap-2 overflow-x-auto">
              {fams.map((f) => (
                <button key={f.slug} type="button" onClick={() => nav(`/r/products?fam=${f.slug}`)} className="flex shrink-0 items-center gap-2 rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface)] p-1.5 pr-3">
                  <SafeImg src={f.image} alt="" className="h-10 w-10 rounded-[var(--r-md)] bg-white object-contain" />
                  <span className="text-left"><span className="block text-[12.5px] font-bold">Avatar {f.name}</span><span className="block text-[11px] text-[var(--accent-text)]">{t('See prices')}</span></span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function LearnScreen({ onSignedOut }: { onSignedOut: SignedOutFn }) {
  const { data: learn, error, loading, reload } = useLoad<Learn>(() => loadLearn(), [], onSignedOut);
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [topic, setTopic] = useState('');
  const { hindi, t } = useLang();
  const answerCount = (n: number) => t(n === 1 ? '{n} answer' : '{n} answers', { n });
  const [tool, setTool] = useState<(typeof TOOLS)[number]['id'] | null>(null);
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  const found = useMemo(() => {
    if (!learn || !words.length) return [];
    return learn.answers.map((a) => {
      const qq = a.q.toLowerCase(); const hay = `${a.k} ${a.a} ${a.hi || ''}`.toLowerCase();
      const hit = (w: string) => (qq.includes(w) ? 3 : hay.includes(w) ? 1 : 0);
      return { a, s: words.reduce((n, w) => n + Math.max(hit(w), GLOSS[w] ? hit(GLOSS[w]) : 0), 0) };
    }).filter((x) => x.s >= words.length).sort((x, y) => y.s - x.s).slice(0, 30).map((x) => x.a);
  }, [learn, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const logged = useRef('');
  useEffect(() => {
    const query = q.trim();
    if (query.length < 3 || !learn) return;
    const t = window.setTimeout(() => { if (logged.current !== query) { logged.current = query; api.logSearch(query, found.length, 'learn').catch(() => {}); } }, 1500);
    return () => window.clearTimeout(t);
  }, [q, found.length, learn]);

  if (loading && !learn) return <Skeleton rows={8} />;
  if (error) return <InlineError error={error} onRetry={reload} />;
  if (!learn || !learn.answers.length) return <EmptyState title={t('Learn is being set up')} sub={t('Ask any question with the Ask button meanwhile.')} />;
  const inTopic = topic ? learn.answers.filter((a) => a.t === topic) : [];
  const ask = (text: string) => nav(`/r/ask?q=${encodeURIComponent(text)}`);

  return (
    <div className="space-y-4">
      <button type="button" onClick={() => ask(q.trim() || '')} className="w-full rounded-[var(--r-xl)] bg-[var(--accent)] p-4 text-left text-white active:opacity-90">
        <div className="text-[17px] font-bold">{t('Ask anything electrical')}</div>
        <div className="mt-0.5 text-[13px] opacity-90">{t('Wiring, fan size, MCB, earthing, why a light flickers, what to stock. In English or Hindi.')}</div>
      </button>
      <div>
        <SectionTitle>{t('Measure it yourself')}</SectionTitle>
        <div className="grid grid-cols-2 gap-2">
          {TOOLS.map((x) => (
            <button key={x.id} type="button" onClick={() => setTool(tool === x.id ? null : x.id)} aria-expanded={tool === x.id}
              className={`rounded-[var(--r-lg)] border p-3 text-left ${tool === x.id ? 'border-[var(--accent)] bg-[var(--surface)]' : 'border-[var(--border)] bg-[var(--surface)]'}`}>
              <div className="text-[14px] font-bold text-[var(--accent-text)]">{t(x.title)}</div>
              <div className="mt-0.5 text-[11.5px] leading-snug text-[var(--text-3)]">{t(x.sub)}</div>
            </button>
          ))}
        </div>
        {tool && <div className="mt-2"><ToolPanel id={tool} /></div>}
      </div>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1"><SearchBar value={q} onChange={setQ} placeholder={t('Search {n} answers…', { n: learn.answers.length })} /></div>
        <LangToggle />
      </div>
      {words.length > 0 ? (
        found.length ? <MCard>{found.map((a) => <AnswerCard key={a.q} a={a} learn={learn} />)}</MCard> : (
          <EmptyState title={t('No ready answer for that')} sub={t('Ask it and get an answer right away.')} action={<button type="button" onClick={() => ask(q)} className="rounded-[var(--r-md)] bg-[var(--accent)] px-4 py-2 text-[13px] font-bold text-white">{t('Ask “{q}”', { q })}</button>} />
        )
      ) : topic ? (
        <div>
          <SectionTitle action={<button type="button" onClick={() => setTopic('')} className="-my-2 -mr-2 inline-flex min-h-11 items-center rounded-full px-3 text-[13px] font-semibold text-[var(--accent-text)]">{t('All topics')}</button>}>{((tp) => (hindi && tp?.hindi ? tp.hindi : tp?.name))(learn.topics.find((x) => x.slug === topic))}</SectionTitle>
          <MCard>{inTopic.map((a) => <AnswerCard key={a.q} a={a} learn={learn} />)}</MCard>
        </div>
      ) : (
        <>
          <div>
            <SectionTitle>{t('Topics')}</SectionTitle>
            <div className="grid grid-cols-2 gap-2">
              {learn.topics.map((t) => (
                <button key={t.slug} type="button" onClick={() => setTopic(t.slug)} className="rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface)] p-3 text-left active:bg-[var(--surface-3)]">
                  <div className="text-[13.5px] font-bold leading-snug">{hindi && t.hindi ? t.hindi : t.name}</div>
                  <div className="mt-0.5 text-[12px] text-[var(--text-4)]">{answerCount(learn.answers.filter((a) => a.t === t.slug).length)}</div>
                </button>
              ))}
            </div>
          </div>
          <div>
            <SectionTitle>{t('Avatar product guides')}</SectionTitle>
            <div className="-mx-3 flex gap-2.5 overflow-x-auto px-3 pb-1">
              {learn.families.map((f) => (
                <button key={f.slug} type="button" onClick={() => nav(`/r/products?fam=${f.slug}`)} className="w-32 shrink-0 overflow-hidden rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface)] text-left">
                  <div className="flex h-24 items-center justify-center bg-white"><SafeImg src={f.image} alt="" loading="lazy" className="h-full w-full object-contain p-1.5" fallback={<LetterTile name={f.name} className="text-[24px]" />} /></div>
                  <div className="p-2 text-[12.5px] font-bold leading-snug">{f.name}</div>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

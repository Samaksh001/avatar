import React from 'react';
import AgentChat from '../components/AgentChat';
import { useSearchParams } from 'react-router-dom';
import { api, SignedOut } from './api';

const ASK = ['How much do I owe?', 'Where is my last order?', 'Which fan size for a 12 x 14 ft room?', 'Show Avatar panel lights with my price'];

export function AssistantScreen({ onSignedOut }: { onSignedOut: () => void }) {
  async function guard<T>(p: Promise<T>): Promise<T> {
    try { return await p; } catch (e) { if (e instanceof SignedOut) onSignedOut(); throw e; }
  }
  const [sp] = useSearchParams();
  return (
    <AgentChat initialQuestion={sp.get('q') || undefined} send={(m) => guard(api.assistant(m))} confirm={(a) => guard(api.assistantConfirm(a))} storageKey="avatar.agent.r"
      suggestions={ASK} placeholder="Ask in English or Hindi…"
      intro={<div className="text-[14px] text-[var(--text-2)]">Ask about your account, orders, prices or stock, or tell it what to order. Nothing is ordered until you press Confirm.</div>} />
  );
}

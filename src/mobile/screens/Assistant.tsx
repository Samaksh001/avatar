import React from 'react';
import AgentChat from '../../components/AgentChat';
import { agentRepo } from '../../data/repositories/agentRepo';
import { useAuth } from '../../app/useAuth';

const SALESMAN = ['Which of my retailers owe the most and have not paid for 60 days?', 'Who has not bought anything for a month?', 'What Avatar stock is stuck and who should I push it to?', 'Plan my day'];
const OFFICE = ['Who owes us the most and when did they last buy?', 'Which items are stuck with no sale for 30 days?', 'How are sales this month compared to last month?', 'Which salesman has the most points?'];

export default function Assistant() {
  const { user } = useAuth();
  const field = /salesman/i.test(String(user?.role || ''));
  return (
    <AgentChat send={agentRepo.ask} confirm={agentRepo.confirm} storageKey="avatar.agent.m"
      suggestions={field ? SALESMAN : OFFICE} placeholder="Ask in English or Hindi…"
      intro={<div className="text-[14px] text-[var(--text-2)]">Ask anything about your parties, sales, stock, dues or tasks. It checks the real figures first. Anything it wants to change waits for you to press Confirm.</div>} />
  );
}

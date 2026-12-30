const words = (value) => String(value || '').toLowerCase();

export function analyseCall({ purpose, transcript = [], outcome = {}, durationSeconds = 0 }) {
  const customerText = transcript.filter((line) => String(line?.speaker || line?.role || '').toLowerCase() === 'customer').map((line) => String(line.text || '')).join(' ');
  const all = words(customerText + ' ' + outcome.note);
  const dispute = /wrong.*(?:balance|invoice|ledger)|(?:balance|invoice|ledger).*wrong|dispute|not received/.test(all);
  const angry = /angry|fraud|cheat|harass|stop calling|legal|complaint/.test(all);
  const callback = /call.*later|callback|busy|tomorrow|after/.test(all);
  const human = /salesman|manager|accounts|human|person/.test(all);
  const promise = Number(outcome.promiseAmount) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(String(outcome.promiseDate || ''));
  const sentiment = angry ? 'negative' : dispute ? 'concerned' : promise ? 'cooperative' : callback ? 'neutral' : 'unknown';
  const escalation = dispute ? { type: 'accounts_dispute', priority: 'high', reason: 'Customer challenged the balance or invoice.' } : angry ? { type: 'manager_review', priority: 'high', reason: 'Customer language indicates frustration or a complaint.' } : human ? { type: 'human_callback', priority: 'normal', reason: 'Customer requested a staff member.' } : null;
  const nextBestAction = escalation ? 'Pause automation and route to the assigned human team.' : promise ? `Wait for the promised payment on ${outcome.promiseDate}; do not schedule another reminder first.` : callback ? 'Schedule a staff-approved callback inside the customer contact window.' : 'Review the transcript and schedule the next compliant contact attempt if needed.';
  const points = [transcript.length >= 2, durationSeconds >= 5, Boolean(outcome && Object.keys(outcome).length), !/threat|penalty|legal action/.test(all)].filter(Boolean).length;
  const qualityScore = Math.round((points / 4) * 100);
  const summary = promise ? `Payment commitment captured: ${outcome.promiseAmount} by ${outcome.promiseDate}.` : dispute ? 'Customer raised a payment dispute that needs accounts review.' : callback ? 'Customer requested a later callback.' : customerText ? 'Customer response captured; review the transcript for the next action.' : 'No customer response was captured.';
  return { version: 1, purpose: purpose || 'customer_communication', summary, sentiment, escalation, nextBestAction, qualityScore, durationSeconds, analysedAt: new Date().toISOString() };
}

import React from 'react';

type Row = Record<string, any>;

export default function Timeline({ events }: { events: Row[] }) {
  if (!events.length) return <div className="py-6 text-center text-sm" style={{ color: 'var(--text-4)' }}>No history yet.</div>;
  return (
    <div className="space-y-0">
      {events.map((event, index) => (
        <div key={event.id} className="enter relative flex gap-3 pb-4 last:pb-0" style={{ ['--enter-i' as any]: Math.min(index, 12) }}>
          <div className="flex flex-col items-center">
            <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: index === events.length - 1 ? 'var(--accent)' : 'var(--border-strong)' }} />
            {index < events.length - 1 && <span className="w-px flex-1" style={{ background: 'var(--border)' }} />}
          </div>
          <div className="flex-1 pb-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-sm font-medium" style={{ color: 'var(--text)' }}>
                {event.to_status ? (event.from_status ? `${event.from_status} → ${event.to_status}` : event.to_status) : event.event_type}
              </span>
              <span className="text-xs" style={{ color: 'var(--text-4)' }}>{new Date(event.created_at).toLocaleString()}</span>
            </div>
            {event.note && <div className="mt-0.5 text-sm" style={{ color: 'var(--text-2)' }}>{event.note}</div>}
            <div className="mt-0.5 text-xs" style={{ color: 'var(--text-4)' }}>{event.actor_name || 'system'}{event.source_channel && event.source_channel !== 'staff' ? ` · via ${event.source_channel}` : ''}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

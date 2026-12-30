import { useEffect, useState } from 'react';
import { chatRepo } from '../data/repositories/chatRepo';
import { useAuth } from './useAuth';

export function useChatUnread(): number {
  const { user } = useAuth();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!user) { setUnread(0); return; }
    let alive = true;
    let strikes = 0;
    let id: ReturnType<typeof setInterval>;
    const tick = async () => {
      try {
        const r = await chatRepo.unread();
        if (!alive) return;
        strikes = 0;
        setUnread(r.unread || 0);
      } catch {
        if (!alive) return;
        setUnread(0);
        if (++strikes >= 3) clearInterval(id);
      }
    };
    tick();
    id = setInterval(() => { if (document.visibilityState === 'visible') void tick(); }, 15000);
    const onShow = () => { if (document.visibilityState === 'visible' && strikes < 3) void tick(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { alive = false; clearInterval(id); document.removeEventListener('visibilitychange', onShow); };
  }, [user]);

  return unread;
}

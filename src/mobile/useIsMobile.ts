import { useEffect, useState } from 'react';
import { isPcMode, PC_MODE_EVENT } from '../app/pcMode';

export const MOBILE_BREAKPOINT = 768;

const read = () => typeof window !== 'undefined' && window.innerWidth < MOBILE_BREAKPOINT && !isPcMode();

export function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(read);
  useEffect(() => {
    setMobile(read());
    const onChange = () => setMobile(read());
    window.addEventListener('resize', onChange);
    window.addEventListener(PC_MODE_EVENT, onChange);
    return () => { window.removeEventListener('resize', onChange); window.removeEventListener(PC_MODE_EVENT, onChange); };
  }, []);
  return mobile;
}

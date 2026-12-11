import { useEffect, useState } from 'react';

const QUERY = '(min-width: 1024px)';

/** true on laptop/desktop widths, false on phones & small tablets */
export function useIsDesktop() {
  const [is, setIs] = useState(() => window.matchMedia(QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(QUERY);
    const on = () => setIs(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return is;
}

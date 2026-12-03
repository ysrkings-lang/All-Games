import { useEffect, useRef } from 'react';

/** Calls show() each time the table's reshuffle counter goes up (not for a count already there when the screen opens). */
export function useReshuffleNotice(count: number | undefined, show: () => void) {
  const seen = useRef(count ?? 0);
  useEffect(() => {
    const now = count ?? 0;
    if (now > seen.current) show();
    seen.current = now;
  }, [count, show]);
}

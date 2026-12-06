// A list that loads a page at a time, with "Show more" at its foot.

import { useCallback, useEffect, useRef, useState } from 'react';

export function usePaged<T>(load: (limit: number, offset: number) => Promise<T[]>, key: string, size = 50) {
  const [rows, setRows] = useState<T[]>([]);
  const [state, setState] = useState<'loading' | 'more' | 'end' | 'failed'>('loading');
  const loader = useRef(load);
  loader.current = load;
  const run = useRef(0);

  const loadPage = useCallback((offset: number) => {
    const mine = ++run.current;
    setState('loading');
    loader.current(size, offset)
      .then(found => {
        if (mine !== run.current) return;
        setRows(current => (offset ? [...current, ...found] : found));
        setState(found.length < size ? 'end' : 'more');
      })
      .catch(() => { if (mine === run.current) setState('failed'); });
  }, [size]);

  useEffect(() => { setRows([]); loadPage(0); }, [key, loadPage]);
  return { rows, state, more: () => loadPage(rows.length) };
}

export function PagedFoot({ state, more, empty, count }: { state: 'loading' | 'more' | 'end' | 'failed'; more: () => void; empty: string; count: number }) {
  if (state === 'loading') return <p className="empty">{count ? 'Loading more…' : 'Loading…'}</p>;
  if (state === 'failed') return <p className="empty">This could not be loaded.</p>;
  if (state === 'more') return <button className="pbtn more" onClick={more}>Show more</button>;
  return count ? null : <p className="empty">{empty}</p>;
}

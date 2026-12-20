'use client';
import { useMemo, useState } from 'react';
import { L } from '@hms/ui';

/** Rows per page offered everywhere. The first entry is the default. */
export const PAGE_SIZES = [10, 25, 50, 100] as const;

export type PagerState = {
  total: number;
  page: number;
  pages: number;
  size: number;
  setPage: (page: number) => void;
  setSize: (size: number) => void;
};

/**
 * Client-side paging for a list that is already loaded.
 * `resetKey` sends the reader back to page 1 when a filter or search changes.
 * Returns the rows to show and the state for <Pager />.
 */
export function usePaged<T>(items: readonly T[], resetKey?: string | number) {
  const [size, setSizeState] = useState<number>(PAGE_SIZES[0]);
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(page, pages);
  // Back to page 1 when the filter or search changes (adjusting state while rendering, not in an effect).
  const [seenKey, setSeenKey] = useState(resetKey);
  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setPage(1);
  }
  const rows = useMemo(() => items.slice((current - 1) * size, current * size), [items, current, size]);
  const pager: PagerState = {
    total: items.length,
    page: current,
    pages,
    size,
    setPage,
    setSize: (n) => {
      setSizeState(n);
      setPage(1);
    },
  };
  return { rows, pager };
}

/** Footer for a paged list: range, rows-per-page picker and previous / next. */
export function Pager({ total, page, pages, size, setPage, setSize }: PagerState) {
  // Nothing to page through and the reader has not changed the size: stay out of the way.
  if (total <= PAGE_SIZES[0] && size === PAGE_SIZES[0]) return null;
  const from = total === 0 ? 0 : (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  return (
    <div className="ws-pager" role="navigation" aria-label="Pagination">
      <span className="ws-pager-count" aria-live="polite">
        <L en={`Showing ${from}–${to} of ${total}`} />
      </span>
      <label className="ws-pager-size">
        <span>
          <L en="Rows per page" />
        </span>
        <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <div className="ws-pager-nav">
        <button type="button" disabled={page <= 1} onClick={() => setPage(1)} aria-label="First page">
          «
        </button>
        <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          <L en="Previous" />
        </button>
        <span className="ws-pager-page">
          <L en={`Page ${page} of ${pages}`} />
        </span>
        <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>
          <L en="Next" />
        </button>
        <button type="button" disabled={page >= pages} onClick={() => setPage(pages)} aria-label="Last page">
          »
        </button>
      </div>
    </div>
  );
}

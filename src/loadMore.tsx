import { useState } from 'react';

type MoreState = { status: 'idle'; added?: number } | { status: 'loading' } | { status: 'failed' };

interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export function useLoadMore<T>(first: Page<T>, fetchPage: (cursor: string | null) => Promise<Page<T>>) {
  const [page, setPage] = useState(first);
  const [more, setMore] = useState<MoreState>({ status: 'idle' });

  async function loadMore() {
    setMore({ status: 'loading' });
    try {
      const next = await fetchPage(page.nextCursor);
      setPage((current) => ({ items: [...current.items, ...next.items], nextCursor: next.nextCursor }));
      setMore({ status: 'idle', added: next.items.length });
    } catch {
      setMore({ status: 'failed' });
    }
  }

  function replaceItem(matches: (item: T) => boolean, replacement: (item: T) => T) {
    setPage((current) => ({
      ...current,
      items: current.items.map((item) => (matches(item) ? replacement(item) : item)),
    }));
  }

  return { ...page, more, loadMore, replaceItem };
}

export function LoadMore({ more, nextCursor, loadMore }: {
  more: MoreState;
  nextCursor: string | null;
  loadMore: () => Promise<void>;
}) {
  return (
    <>
      <p className="visually-hidden" role="status">
        {more.status === 'idle' && more.added !== undefined
          ? `${more.added} more ${more.added === 1 ? 'listing' : 'listings'} loaded`
          : ''}
      </p>
      {more.status === 'failed' && (
        <p className="error" role="alert">
          Couldn&apos;t load more listings.
        </p>
      )}
      {nextCursor !== null && (
        <button
          type="button"
          className="button button-secondary"
          disabled={more.status === 'loading'}
          onClick={() => void loadMore()}
        >
          {more.status === 'loading' ? 'Loading more…' : more.status === 'failed' ? 'Retry' : 'Load more'}
        </button>
      )}
    </>
  );
}

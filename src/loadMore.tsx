import { useState } from 'react';

type MoreState = { status: 'idle'; added?: number } | { status: 'loading' } | { status: 'failed' };

interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export function countText(count: number, added: boolean, noun: string) {
  return `${count} ${added ? 'more ' : ''}${noun}${count === 1 ? '' : 's'} loaded`;
}

export function useLoadMore<T extends { id: string }>(first: Page<T>, fetchPage: (cursor: string | null) => Promise<Page<T>>) {
  const [page, setPage] = useState(first);
  const [more, setMore] = useState<MoreState>({ status: 'idle' });

  async function loadMore() {
    setMore({ status: 'loading' });
    try {
      const next = await fetchPage(page.nextCursor);
      const added = next.items.filter((item) => !page.items.some((shown) => shown.id === item.id));
      setPage((current) => ({ items: [...current.items, ...added], nextCursor: next.nextCursor }));
      setMore({ status: 'idle', added: added.length });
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

export function LoadMore({ noun, more, nextCursor, loadMore }: {
  noun: string;
  more: MoreState;
  nextCursor: string | null;
  loadMore: () => Promise<void>;
}) {
  return (
    <>
      {more.status === 'failed' && (
        <p className="error" role="alert">
          Couldn&apos;t load more {noun}s.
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

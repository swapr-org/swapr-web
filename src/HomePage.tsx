import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link } from 'react-router';
import Announcement, { LoadedAnnouncement } from './Announcement';
import { isNotFound } from './api';
import { useDismissals } from './dismissals';
import { useFeedService, type FeedPage } from './feedService';
import { ListingCard } from './listings';
import { useListingService } from './listingService';
import LoadFailed from './LoadFailed';
import { LoadMore, useLoadMore } from './loadMore';
import { useLoadedProfile } from './profile';
import { useLoad } from './useLoad';
import { usePageTitle } from './usePageTitle';

type FeedItem = FeedPage['items'][number];

function withIds({ items, nextCursor }: FeedPage) {
  return { items: items.map((item) => ({ ...item, id: item.listingId })), nextCursor };
}

function Card({
  item,
  hidden,
  cardRef,
  drop,
  dismiss,
}: {
  item: FeedItem;
  hidden: boolean;
  cardRef: (card: HTMLElement | null) => () => void;
  drop: (listingId: string) => void;
  dismiss: (listingId: string, title: string) => void;
}) {
  const listingService = useListingService();
  const detail = useLoad(() => listingService.getListing(item.listingId));
  const gone = detail.status === 'failed' && isNotFound(detail.error);
  const report = useEffectEvent(() => drop(item.listingId));

  useEffect(() => {
    if (gone) {
      report();
    }
  }, [gone]);

  return (
    <li className="feed-card" ref={cardRef} hidden={hidden}>
      {detail.status === 'loading' && (
        <div className="card">
          <span className="photo photo-missing">Loading…</span>
        </div>
      )}
      {detail.status === 'failed' && (
        <div className="card">
          <LoadFailed message="Couldn't load this listing." retry={detail.retry} />
        </div>
      )}
      {detail.status === 'loaded' && (
        <>
          <ListingCard listing={detail.data} photo={detail.data.photos[0]?.url} distanceKm={item.distanceKm} />
          <button
            type="button"
            className="button button-secondary"
            aria-label={`Not interested in ${detail.data.title}`}
            onClick={() => dismiss(item.listingId, detail.data.title)}
          >
            Not interested
          </button>
        </>
      )}
    </li>
  );
}

function useAutoLoad({ more, nextCursor, loadMore }: {
  more: { status: 'idle' | 'loading' | 'failed' };
  nextCursor: string | null;
  loadMore: () => Promise<void>;
}) {
  const end = useRef<HTMLDivElement>(null);
  const load = useEffectEvent(loadMore);

  useEffect(() => {
    if (more.status !== 'idle' || nextCursor === null) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.at(-1)?.isIntersecting) {
          observer.disconnect();
          void load();
        }
      },
      { rootMargin: '400px' },
    );
    observer.observe(end.current!);
    return () => observer.disconnect();
  }, [more.status, nextCursor]);

  return end;
}

function Cards({ first, region }: { first: FeedPage; region: HTMLElement | null }) {
  const { profile } = useLoadedProfile();
  const feedService = useFeedService();
  const page = useLoadMore(withIds(first), async (cursor) => withIds(await feedService.getFeed(cursor)));
  const end = useAutoLoad(page);
  const [dropped, setDropped] = useState<ReadonlySet<string>>(new Set());
  const { dismissed, dismiss, cardRef, undoBar } = useDismissals();
  const items = page.items.filter((item) => !dropped.has(item.listingId));
  const empty = page.nextCursor === null && items.every((item) => dismissed.has(item.listingId));

  return (
    <>
      {empty && (
        <div className="empty">
          <Announcement region={region}>
            <p>
              Nothing to show within {profile.radiusKm} km of {profile.city!.name} right now.
            </p>
          </Announcement>
          <Link className="inline-link" to="/profile">
            Try a wider radius
          </Link>
        </div>
      )}
      {!empty && page.more.status === 'idle' && (
        <LoadedAnnouncement region={region} first={first.items.length} added={page.more.added} />
      )}
      <ul className="cards">
        {items.map((item) => (
          <Card
            key={item.listingId}
            item={item}
            hidden={dismissed.has(item.listingId)}
            cardRef={cardRef(item.listingId)}
            drop={(id) => setDropped((current) => new Set(current).add(id))}
            dismiss={dismiss}
          />
        ))}
      </ul>
      <div ref={end}>
        <LoadMore noun="listing" {...page} />
      </div>
      {undoBar}
    </>
  );
}

export default function HomePage() {
  usePageTitle('Home');
  const { profile } = useLoadedProfile();
  const feedService = useFeedService();
  const first = useLoad(() => feedService.getFeed());
  const [region, setRegion] = useState<HTMLElement | null>(null);

  return (
    <div className="home">
      <h1 tabIndex={-1}>Home</h1>
      <p>
        Picked for you within {profile.radiusKm} km of {profile.city!.name}
      </p>
      <Link className="inline-link" to="/browse">
        Browse nearby items
      </Link>
      <div role="status" ref={setRegion} />
      {first.status === 'loading' && (
        <Announcement region={region}>
          <p>Loading…</p>
        </Announcement>
      )}
      {first.status === 'failed' && <LoadFailed message="Couldn't load your feed." retry={first.retry} />}
      {first.status === 'loaded' && <Cards first={first.data} region={region} />}
    </div>
  );
}

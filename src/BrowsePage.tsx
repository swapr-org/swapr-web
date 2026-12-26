import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router';
import CategoryFilter, { categoryPath } from './CategoryFilter';
import { conditionLabels, distanceText, ListingPhoto } from './listings';
import { useListingService, type BrowseQuery, type NearbyListing, type NearbyListingPage } from './listingService';
import LoadFailed from './LoadFailed';
import { useLoadedProfile } from './profile';
import { useLoad } from './useLoad';
import { usePageTitle } from './usePageTitle';
import { useUserService } from './userService';

type MoreState = { status: 'idle'; added?: number } | { status: 'loading' } | { status: 'failed' };

function Announcement({ region, children }: { region: HTMLElement | null; children: ReactNode }) {
  return region && createPortal(children, region);
}

function countText(count: number, added: boolean) {
  return `${count} ${added ? 'more ' : ''}${count === 1 ? 'listing' : 'listings'} loaded`;
}

function Card({ listing }: { listing: NearbyListing }) {
  return (
    <li>
      <Link className="card" to={`/listings/${listing.id}`}>
        <ListingPhoto url={listing.coverPhoto?.url} alt={listing.title} />
        <span className="card-title">{listing.title}</span>
        <span>{conditionLabels[listing.condition]}</span>
        <span className="hint">{listing.city.name}</span>
        <span className="hint">{distanceText(listing.distanceKm)}</span>
      </Link>
    </li>
  );
}

function Cards({
  query,
  first,
  region,
}: {
  query: BrowseQuery;
  first: NearbyListingPage;
  region: HTMLElement | null;
}) {
  const listingService = useListingService();
  const [page, setPage] = useState(first);
  const [more, setMore] = useState<MoreState>({ status: 'idle' });

  async function loadMore() {
    setMore({ status: 'loading' });
    try {
      const next = await listingService.browse(query, page.nextCursor);
      setPage({ items: [...page.items, ...next.items], nextCursor: next.nextCursor });
      setMore({ status: 'idle', added: next.items.length });
    } catch {
      setMore({ status: 'failed' });
    }
  }

  return (
    <>
      {more.status === 'idle' && (
        <Announcement region={region}>
          <p className="visually-hidden">
            {more.added === undefined ? countText(first.items.length, false) : countText(more.added, true)}
          </p>
        </Announcement>
      )}
      <ul className="cards">
        {page.items.map((listing) => (
          <Card key={listing.id} listing={listing} />
        ))}
      </ul>
      {more.status === 'failed' && (
        <p className="error" role="alert">
          Couldn&apos;t load more listings.
        </p>
      )}
      {page.nextCursor !== null && (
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

function Results({
  query,
  cityName,
  clear,
  region,
}: {
  query: BrowseQuery;
  cityName: string;
  clear: () => void;
  region: HTMLElement | null;
}) {
  const listingService = useListingService();
  const first = useLoad(() => listingService.browse(query));

  if (first.status === 'loading') {
    return (
      <Announcement region={region}>
        <p>Loading…</p>
      </Announcement>
    );
  }
  if (first.status === 'failed') {
    return <LoadFailed message="Couldn't load listings." retry={first.retry} />;
  }
  if (first.data.items.length === 0) {
    return (
      <div className="empty">
        <Announcement region={region}>
          <p>
            No listings {query.categoryId !== null && 'in this category '}within {query.radiusKm} km of {cityName}.
          </p>
        </Announcement>
        <Link className="inline-link" to="/profile">
          Try a wider radius
        </Link>
        {query.categoryId !== null && (
          <button type="button" className="button button-secondary" onClick={clear}>
            Clear the category
          </button>
        )}
      </div>
    );
  }
  return <Cards query={query} first={first.data} region={region} />;
}

export default function BrowsePage() {
  usePageTitle('Browse');
  const { profile } = useLoadedProfile();
  const userService = useUserService();
  const taxonomy = useLoad(() => userService.getTaxonomy());
  const [searchParams, setSearchParams] = useSearchParams();
  const [region, setRegion] = useState<HTMLElement | null>(null);
  const requested = searchParams.get('category');
  const city = profile.city!;

  const path = taxonomy.status === 'loaded' ? categoryPath(taxonomy.data, requested) : [];
  const categoryId = path.at(-1)?.id ?? null;
  const waiting = requested !== null && taxonomy.status === 'loading';

  function pick(id: string | null) {
    setSearchParams(id === null ? {} : { category: id });
  }

  return (
    <>
      <h1 tabIndex={-1}>Browse</h1>
      <p>
        Within {profile.radiusKm} km of {city.name}
      </p>
      <Link className="inline-link" to="/profile">
        Change on your profile
      </Link>
      {taxonomy.status === 'loaded' && <CategoryFilter roots={taxonomy.data} path={path} pick={pick} />}
      {taxonomy.status === 'failed' && <LoadFailed message="Couldn't load categories." retry={taxonomy.retry} />}
      <div role="status" ref={setRegion} />
      {waiting ? (
        <Announcement region={region}>
          <p>Loading…</p>
        </Announcement>
      ) : (
        <Results
          key={categoryId ?? ''}
          query={{ latitude: city.latitude, longitude: city.longitude, radiusKm: profile.radiusKm, categoryId }}
          cityName={city.name}
          clear={() => pick(null)}
          region={region}
        />
      )}
    </>
  );
}

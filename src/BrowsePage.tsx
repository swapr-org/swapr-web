import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import Announcement, { LoadedAnnouncement } from './Announcement';
import CategoryFilter, { categoryPath } from './CategoryFilter';
import { ListingCard } from './listings';
import { useListingService, type BrowseQuery, type NearbyListingPage } from './listingService';
import LoadFailed from './LoadFailed';
import { LoadMore, useLoadMore } from './loadMore';
import { useLoadedProfile } from './profile';
import { useLoad } from './useLoad';
import { usePageTitle } from './usePageTitle';
import { useUserService } from './userService';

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
  const page = useLoadMore(first, (cursor) => listingService.browse(query, cursor));

  return (
    <>
      {page.more.status === 'idle' && (
        <LoadedAnnouncement region={region} first={first.items.length} added={page.more.added} />
      )}
      <ul className="cards">
        {page.items.map((listing) => (
          <li key={listing.id}>
            <ListingCard listing={listing} photo={listing.coverPhoto?.url} distanceKm={listing.distanceKm} />
          </li>
        ))}
      </ul>
      <LoadMore noun="listing" {...page} />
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

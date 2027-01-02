import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { isConflict } from './api';
import ConfirmDialog from './ConfirmDialog';
import { ListingPhoto, statusLabels, valueBandLabels } from './listings';
import { useListingService, type OwnListing, type OwnListingPage } from './listingService';
import LoadFailed from './LoadFailed';
import { countText, LoadMore, useLoadMore } from './loadMore';
import { useLoad } from './useLoad';
import { usePageTitle } from './usePageTitle';

interface Notice {
  kind: 'status' | 'error';
  text: string;
}

function Row({ listing, askToWithdraw }: { listing: OwnListing; askToWithdraw: () => void }) {
  return (
    <li id={`listing-${listing.id}`} className="row" tabIndex={-1}>
      <ListingPhoto url={listing.photos[0]?.url} alt={listing.title} />
      <div className="row-details">
        <h2 className="row-title">{listing.title}</h2>
        <p className="hint">{listing.city.name}</p>
        <p>
          {valueBandLabels[listing.valueBand]} · <span className="hint">Only you can see this</span>
        </p>
        <p>{statusLabels[listing.status]}</p>
        {listing.status === 'AVAILABLE' && (
          <div className="actions">
            <Link
              className="button button-secondary"
              to={`/listings/${listing.id}/edit`}
              aria-label={`Edit ${listing.title}`}
            >
              Edit
            </Link>
            <button
              type="button"
              className="button button-secondary"
              aria-label={`Withdraw ${listing.title}`}
              onClick={askToWithdraw}
            >
              Withdraw
            </button>
          </div>
        )}
      </div>
    </li>
  );
}

function Rows({ first, notify, reload }: {
  first: OwnListingPage;
  notify: (notice: Notice | null) => void;
  reload: () => void;
}) {
  const listingService = useListingService();
  const page = useLoadMore(first, listingService.myListings);
  const [asked, setAsked] = useState<OwnListing | null>(null);
  const [withdrawnId, setWithdrawnId] = useState<string | null>(null);

  useEffect(() => {
    if (withdrawnId !== null) {
      document.getElementById(`listing-${withdrawnId}`)?.focus();
    }
  }, [withdrawnId]);

  function ask(listing: OwnListing) {
    notify(null);
    setAsked(listing);
  }

  function withdrawn(listing: OwnListing) {
    page.replaceItem(
      (item) => item.id === listing.id,
      (item) => ({ ...item, status: 'WITHDRAWN' }),
    );
    setAsked(null);
    setWithdrawnId(listing.id);
    notify({ kind: 'status', text: `'${listing.title}' is withdrawn.` });
  }

  function conflicted() {
    notify({ kind: 'error', text: "This listing can't be withdrawn any more" });
    reload();
  }

  if (page.items.length === 0) {
    return <p>You haven&apos;t listed anything yet</p>;
  }
  return (
    <>
      <ul className="rows">
        {page.items.map((listing) => (
          <Row key={listing.id} listing={listing} askToWithdraw={() => ask(listing)} />
        ))}
      </ul>
      <p className="visually-hidden" role="status">
        {page.more.status === 'idle' && page.more.added !== undefined ? countText(page.more.added, true, 'listing') : ''}
      </p>
      <LoadMore noun="listing" {...page} />
      {asked !== null && (
        <ConfirmDialog
          question={`Withdraw '${asked.title}'? Other people will no longer see it, and you can't undo this.`}
          confirmLabel="Withdraw listing"
          pendingLabel="Withdrawing…"
          keepLabel="Keep listing"
          failureText="Couldn't withdraw this listing. Try again."
          confirm={() => listingService.withdraw(asked.id)}
          confirmed={() => withdrawn(asked)}
          isRefusal={isConflict}
          refused={conflicted}
          close={() => setAsked(null)}
        />
      )}
    </>
  );
}

export default function MyListingsPage() {
  usePageTitle('My listings');
  const listingService = useListingService();
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useLoad(() => listingService.myListings());
  const arrived = (useLocation().state as { message?: string } | null)?.message;
  const [notice, setNotice] = useState<Notice | null>(
    arrived === undefined ? null : { kind: 'status', text: arrived },
  );

  useEffect(() => {
    if (notice?.kind === 'error') {
      heading.current!.focus();
    }
  }, [notice]);

  return (
    <div className="page-list">
      <h1 ref={heading} tabIndex={-1}>
        My listings
      </h1>
      <Link className="button button-primary" to="/listings/new">
        List an item
      </Link>
      <p role="status">{notice?.kind === 'status' ? notice.text : ''}</p>
      {notice?.kind === 'error' && (
        <p className="error" role="alert">
          {notice.text}
        </p>
      )}
      {first.status === 'loading' && <p>Loading…</p>}
      {first.status === 'failed' && <LoadFailed message="Couldn't load your listings." retry={first.retry} />}
      {first.status === 'loaded' && <Rows first={first.data} notify={setNotice} reload={first.retry} />}
    </div>
  );
}

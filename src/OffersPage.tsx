import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { isConflict, isNotFound } from './api';
import ConfirmDialog from './ConfirmDialog';
import { isGone, personName } from './conversations';
import { ListingPhoto } from './listings';
import { useListingService, type ListingDetail } from './listingService';
import LoadFailed from './LoadFailed';
import { countText, LoadMore, useLoadMore } from './loadMore';
import { useTradeService, type Offer, type OfferPage, type OfferStatus } from './tradeService';
import { useLoad } from './useLoad';
import { useLookups, type Lookup } from './useLookups';
import { usePageTitle } from './usePageTitle';
import { useUserService, type PublicProfile } from './userService';

type Side = 'sent' | 'received';

interface Notice {
  kind: 'status' | 'error';
  text: string;
}

const sides = {
  sent: {
    title: 'Sent offers',
    offered: 'You offer',
    requested: 'You ask for',
    personId: (offer: Offer) => offer.recipientId,
  },
  received: {
    title: 'Received offers',
    offered: 'They offer',
    requested: 'They ask for',
    personId: (offer: Offer) => offer.offererId,
  },
};

const offerStatusLabels: Record<OfferStatus, string> = {
  PENDING: 'Pending',
  ACCEPTED: 'Accepted',
  DECLINED: 'Declined',
  WITHDRAWN: 'Withdrawn',
  CANCELLED: 'Cancelled: an item is no longer available',
  INVALID: 'No longer valid: an item is no longer available',
};

const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' });

type Listings = ReadonlyMap<string, Lookup<ListingDetail>>;

function Item({ id, listing }: { id: string; listing: Lookup<ListingDetail> | undefined }) {
  if (listing === undefined) {
    return <span className="listing-row">Loading…</span>;
  }
  if (isGone(listing)) {
    return (
      <span className="listing-row">
        <ListingPhoto url={undefined} alt="" />
        <span>No longer available</span>
      </span>
    );
  }
  const loaded = listing.status === 'loaded' ? listing.data : undefined;
  const title = loaded?.title ?? "Couldn't load listing";
  return (
    <Link className="listing-row" to={`/listings/${id}`} aria-label={title}>
      <ListingPhoto url={loaded?.photos[0]?.url} alt="" />
      <span>{title}</span>
    </Link>
  );
}

function Items({ heading, headingId, ids, listings }: {
  heading: string;
  headingId: string;
  ids: string[];
  listings: Listings;
}) {
  return (
    <div>
      <h3 id={headingId} className="offer-side">
        {heading}
      </h3>
      <ul className="offer-items" aria-labelledby={headingId}>
        {ids.map((id) => (
          <li key={id}>
            <Item id={id} listing={listings.get(id)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function titleOf(listing: Lookup<ListingDetail> | undefined): string | undefined {
  return listing?.status === 'loaded' ? listing.data.title : undefined;
}

function Row({ side, offer, person, listings, askToWithdraw }: {
  side: Side;
  offer: Offer;
  person: Lookup<PublicProfile> | undefined;
  listings: Listings;
  askToWithdraw: () => void;
}) {
  const target = titleOf(listings.get(offer.listingId));

  return (
    <li id={`offer-${offer.id}`} className="row offer" tabIndex={-1}>
      <h2 className="row-title">{personName(person)}</h2>
      <p className="hint">
        <time dateTime={offer.createdAt}>{dateFormat.format(new Date(offer.createdAt))}</time>
      </p>
      <p>{offerStatusLabels[offer.status]}</p>
      <Items
        heading={sides[side].offered}
        headingId={`offered-${offer.id}`}
        ids={offer.offeredItemIds}
        listings={listings}
      />
      <Items
        heading={sides[side].requested}
        headingId={`requested-${offer.id}`}
        ids={offer.requestedItemIds}
        listings={listings}
      />
      {side === 'sent' && offer.status === 'PENDING' && (
        <button
          type="button"
          className="button button-secondary"
          aria-label={target === undefined ? undefined : `Withdraw offer for ${target}`}
          onClick={askToWithdraw}
        >
          Withdraw offer
        </button>
      )}
    </li>
  );
}

function Rows({ side, first, notify, reload }: {
  side: Side;
  first: OfferPage;
  notify: (notice: Notice | null) => void;
  reload: () => void;
}) {
  const tradeService = useTradeService();
  const listingService = useListingService();
  const userService = useUserService();
  const page = useLoadMore(first, side === 'sent' ? tradeService.sentOffers : tradeService.receivedOffers);
  const listings = useLookups(
    page.items.flatMap((offer) => [...offer.offeredItemIds, ...offer.requestedItemIds]),
    (id) => listingService.getListing(id),
  );
  const people = useLookups(page.items.map(sides[side].personId), userService.getPublicProfile);
  const [asked, setAsked] = useState<Offer | null>(null);
  const [withdrawnId, setWithdrawnId] = useState<string | null>(null);
  const askedTitle = asked === null ? undefined : titleOf(listings.get(asked.listingId));
  const offerFor = askedTitle === undefined ? 'this offer' : `your offer for '${askedTitle}'`;

  useEffect(() => {
    if (withdrawnId !== null) {
      document.getElementById(`offer-${withdrawnId}`)?.focus();
    }
  }, [withdrawnId]);

  function ask(offer: Offer) {
    notify(null);
    setAsked(offer);
  }

  function withdrawn(result: Offer) {
    page.replaceItem(
      (item) => item.id === result.id,
      () => result,
    );
    setAsked(null);
    setWithdrawnId(result.id);
    notify({
      kind: 'status',
      text: askedTitle === undefined ? 'Your offer is withdrawn.' : `Your offer for '${askedTitle}' is withdrawn.`,
    });
  }

  function refused() {
    notify({ kind: 'error', text: "This offer can't be withdrawn any more" });
    reload();
  }

  if (page.items.length === 0) {
    return side === 'sent' ? (
      <div className="empty">
        <p>You haven&apos;t sent any offers yet.</p>
        <Link className="inline-link" to="/browse">
          Browse nearby items
        </Link>
      </div>
    ) : (
      <p>Offers on your listings appear here.</p>
    );
  }
  return (
    <>
      <ul className="rows">
        {page.items.map((offer) => (
          <Row
            key={offer.id}
            side={side}
            offer={offer}
            person={people.get(sides[side].personId(offer))}
            listings={listings}
            askToWithdraw={() => ask(offer)}
          />
        ))}
      </ul>
      <p className="visually-hidden" role="status">
        {page.more.status === 'idle' && page.more.added !== undefined ? countText(page.more.added, true, 'offer') : ''}
      </p>
      <LoadMore noun="offer" {...page} />
      {asked !== null && (
        <ConfirmDialog
          question={`Withdraw ${offerFor}? You can't undo this.`}
          confirmLabel="Withdraw offer"
          pendingLabel="Withdrawing…"
          keepLabel="Keep offer"
          failureText="Couldn't withdraw this offer. Try again."
          confirm={() => tradeService.withdraw(asked.id)}
          confirmed={withdrawn}
          isRefusal={(error) => isConflict(error) || isNotFound(error)}
          refused={refused}
          close={() => setAsked(null)}
        />
      )}
    </>
  );
}

export default function OffersPage({ side }: { side: Side }) {
  usePageTitle(sides[side].title);
  const tradeService = useTradeService();
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useLoad(() => (side === 'sent' ? tradeService.sentOffers() : tradeService.receivedOffers()));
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
        My offers
      </h1>
      <nav className="tabs" aria-label="Offers">
        <NavLink to="/offers" end>
          Sent
        </NavLink>
        <NavLink to="/offers/received">Received</NavLink>
      </nav>
      <p role="status">{notice?.kind === 'status' ? notice.text : ''}</p>
      {notice?.kind === 'error' && (
        <p className="error" role="alert">
          {notice.text}
        </p>
      )}
      {first.status === 'loading' && <p>Loading…</p>}
      {first.status === 'failed' && <LoadFailed message="Couldn't load your offers." retry={first.retry} />}
      {first.status === 'loaded' && (
        <Rows side={side} first={first.data} notify={setNotice} reload={first.retry} />
      )}
    </div>
  );
}

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { isConflict, isNotFound, isUnauthorized, ServiceError } from './api';
import { describedBy } from './describedBy';
import { ListingUnavailable } from './ListingPage';
import { conditionLabels, ListingPhoto, uuid } from './listings';
import { useListingService, type AvailableListingPage, type ListingDetail } from './listingService';
import LoadFailed from './LoadFailed';
import { countText, LoadMore, useLoadMore } from './loadMore';
import { useLoadedProfile } from './profile';
import { useTradeService } from './tradeService';
import { useLoad } from './useLoad';
import { usePageTitle } from './usePageTitle';

const itemLimit = 5;
const title = 'Make an offer';

type Chosen = ReadonlyMap<string, string>;

type Failure = { kind: 'pending' } | { kind: 'messages'; messages: string[] };

function ItemText({ item, children }: { item: ListingDetail; children?: ReactNode }) {
  return (
    <>
      <ListingPhoto url={item.photos[0]?.url} alt="" />
      <span className="choice-text">
        <span id={`title-${item.id}`} className="card-title">
          {item.title}
        </span>
        <span id={`condition-${item.id}`} className="hint">
          {conditionLabels[item.condition]}
        </span>
        {children}
      </span>
    </>
  );
}

interface Choosing {
  chosen: Chosen;
  limit: number;
  toggle: (item: ListingDetail) => void;
}

function Choices({ first, userId, shown, fixed, empty, chosen, limit, toggle }: Choosing & {
  first: AvailableListingPage;
  userId: string;
  shown: (item: ListingDetail) => boolean;
  fixed?: ReactNode;
  empty: ReactNode;
}) {
  const listingService = useListingService();
  const page = useLoadMore(first, (cursor) => listingService.availableListings(userId, cursor));
  const items = page.items.filter(shown);

  return (
    <>
      <ul className="choices">
        {fixed}
        {items.map((item) => (
          <li key={item.id}>
            <label className="choice">
              <input
                type="checkbox"
                aria-labelledby={`title-${item.id}`}
                aria-describedby={`condition-${item.id}`}
                checked={chosen.has(item.id)}
                disabled={!chosen.has(item.id) && chosen.size >= limit}
                onChange={() => toggle(item)}
              />
              <ItemText item={item} />
            </label>
          </li>
        ))}
      </ul>
      {items.length === 0 && page.nextCursor === null && empty}
      <p className="visually-hidden" role="status">
        {page.more.status === 'idle' && page.more.added !== undefined ? countText(page.more.added, true, 'item') : ''}
      </p>
      <LoadMore noun="item" {...page} />
    </>
  );
}

function OfferForm({ target }: { target: ListingDetail }) {
  const listingService = useListingService();
  const tradeService = useTradeService();
  const navigate = useNavigate();
  const { profile } = useLoadedProfile();
  const mine = useLoad(() => listingService.availableListings(profile.id));
  const theirs = useLoad(() => listingService.availableListings(target.ownerId));
  const [offered, setOffered] = useState<Chosen>(new Map());
  const [additional, setAdditional] = useState<Chosen>(new Map());
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [unchosen, setUnchosen] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pending, setPending] = useState(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const nothingToOffer =
    mine.status === 'loaded' && mine.data.nextCursor === null && mine.data.items.every((item) => gone.has(item.id));

  const included = (
    <li className="choice">
      <ItemText item={target}>
        <span className="hint">Included</span>
      </ItemText>
    </li>
  );

  function toggled(chosen: Chosen, item: ListingDetail): Chosen {
    const next = new Map(chosen);
    if (!next.delete(item.id)) {
      next.set(item.id, item.title);
    }
    return next;
  }

  function without(chosen: Chosen, ids: string[]): Chosen {
    return new Map([...chosen].filter(([id]) => !ids.includes(id)));
  }

  function refused(itemIds: string[]) {
    if (itemIds.length === 0) {
      setFailure({ kind: 'pending' });
    } else if (itemIds.includes(target.id)) {
      setFailure({ kind: 'messages', messages: ["This listing isn't available any more."] });
    } else {
      const titles = new Map([...offered, ...additional]);
      setFailure({
        kind: 'messages',
        messages: itemIds.map((id) => `'${titles.get(id)}' isn't available any more`),
      });
      setGone((current) => new Set([...current, ...itemIds]));
      setOffered((current) => without(current, itemIds));
      setAdditional((current) => without(current, itemIds));
    }
  }

  async function sendOffer() {
    setFailure(null);
    if (offered.size === 0) {
      setUnchosen(true);
      return;
    }
    setPending(true);
    try {
      await tradeService.makeOffer({
        listingId: target.id,
        offeredItemIds: [...offered.keys()],
        additionalItemIds: [...additional.keys()],
      });
      if (mounted.current) {
        void navigate('/offers', { state: { message: `Your offer for '${target.title}' is sent.` } });
      }
    } catch (error) {
      if (!isUnauthorized(error)) {
        if (isConflict(error)) {
          refused((error as ServiceError).itemIds);
        } else {
          setFailure({ kind: 'messages', messages: ["Couldn't send your offer. Try again."] });
        }
        setPending(false);
      }
    }
  }

  return (
    <div className="form">
      <fieldset className="plain-fieldset choice-group" aria-describedby={describedBy(unchosen && 'unchosen')}>
        <legend>Your items</legend>
        <p className="hint">Choose 1 to {itemLimit}</p>
        <p className="hint" aria-live="polite">
          {offered.size} of {itemLimit} chosen
        </p>
        {unchosen && (
          <p id="unchosen" className="error" role="alert">
            Choose at least one of your items to offer
          </p>
        )}
        {mine.status === 'loading' && <p>Loading…</p>}
        {mine.status === 'failed' && <LoadFailed message="Couldn't load your items." retry={mine.retry} />}
        {mine.status === 'loaded' && (
          <Choices
            first={mine.data}
            userId={profile.id}
            shown={(item) => !gone.has(item.id)}
            empty={
              <div className="empty">
                <p>You have no available items to offer.</p>
                <Link className="inline-link" to="/listings/new">
                  List an item
                </Link>
              </div>
            }
            chosen={offered}
            limit={itemLimit}
            toggle={(item) => {
              setUnchosen(false);
              setFailure(null);
              setOffered((current) => toggled(current, item));
            }}
          />
        )}
      </fieldset>
      <fieldset className="plain-fieldset choice-group">
        <legend>Items you&apos;re asking for</legend>
        <p className="hint" aria-live="polite">
          {additional.size + 1} of {itemLimit} chosen
        </p>
        {theirs.status !== 'loaded' && <ul className="choices">{included}</ul>}
        {theirs.status === 'loading' && <p>Loading…</p>}
        {theirs.status === 'failed' && <LoadFailed message="Couldn't load their items." retry={theirs.retry} />}
        {theirs.status === 'loaded' && (
          <Choices
            first={theirs.data}
            userId={target.ownerId}
            shown={(item) => item.id !== target.id && !gone.has(item.id)}
            fixed={included}
            empty={<p>The owner has no other available items.</p>}
            chosen={additional}
            limit={itemLimit - 1}
            toggle={(item) => {
              setFailure(null);
              setAdditional((current) => toggled(current, item));
            }}
          />
        )}
      </fieldset>
      {failure !== null && (
        <div className="error" role="alert">
          {failure.kind === 'pending' ? (
            <>
              <p>You already have a pending offer for this listing. Withdraw it before making a new one.</p>
              <Link className="inline-link" to="/offers">
                My offers
              </Link>
            </>
          ) : (
            failure.messages.map((message) => <p key={message}>{message}</p>)
          )}
        </div>
      )}
      <div className="actions">
        {mine.status === 'loaded' && !nothingToOffer && (
          <button type="button" className="button button-primary" disabled={pending} onClick={() => void sendOffer()}>
            {pending ? 'Sending…' : 'Send offer'}
          </button>
        )}
        <Link className="button button-secondary" to={`/listings/${target.id}`}>
          Cancel
        </Link>
      </div>
    </div>
  );
}

function Offer({ id }: { id: string }) {
  const listingService = useListingService();
  const { profile } = useLoadedProfile();
  const target = useLoad(() => listingService.getListing(id));

  if (target.status === 'failed' && isNotFound(target.error)) {
    return <ListingUnavailable />;
  }
  return (
    <Page>
      {target.status === 'loading' && <p>Loading…</p>}
      {target.status === 'failed' && <LoadFailed message="Couldn't load this listing." retry={target.retry} />}
      {target.status === 'loaded' &&
        (target.data.ownerId === profile.id ? (
          <div className="empty">
            <p>You can&apos;t make an offer on your own listing</p>
            <Link className="inline-link" to={`/listings/${id}`}>
              Back to your listing
            </Link>
          </div>
        ) : (
          <OfferForm target={target.data} />
        ))}
    </Page>
  );
}

function Page({ children }: { children: ReactNode }) {
  usePageTitle(title);

  return (
    <div className="page-list">
      <h1 tabIndex={-1}>{title}</h1>
      {children}
    </div>
  );
}

export default function OfferPage() {
  const id = useParams().id!;
  return uuid.test(id) ? <Offer key={id} id={id} /> : <ListingUnavailable />;
}

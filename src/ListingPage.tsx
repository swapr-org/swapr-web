import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { isConflict, isNotFound, isUnauthorized } from './api';
import { useChatService } from './chatService';
import { conditionLabels, distanceText, ListingPhoto, uuid } from './listings';
import { useListingService, type ListingDetail, type Photo } from './listingService';
import LoadFailed from './LoadFailed';
import { useLoadedProfile } from './profile';
import { useLoad } from './useLoad';
import { usePageTitle } from './usePageTitle';
import { useUserService } from './userService';

function Gallery({ photos, title }: { photos: Photo[]; title: string }) {
  const [current, setCurrent] = useState(0);

  return (
    <div className="gallery">
      <ListingPhoto url={photos[current]?.url} alt={title} />
      {photos.length > 1 && (
        <ul className="thumbnails">
          {photos.map((photo, index) => (
            <li key={photo.id}>
              <button
                type="button"
                className="thumbnail"
                aria-label={`Photo ${index + 1} of ${photos.length}`}
                aria-current={index === current ? 'true' : undefined}
                onClick={() => setCurrent(index)}
              >
                <ListingPhoto url={photo.url} alt="" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Owner({ id }: { id: string }) {
  const userService = useUserService();
  const owner = useLoad(() => userService.getPublicProfile(id));

  return (
    <section aria-labelledby="listed-by">
      <h2 id="listed-by">Listed by</h2>
      {owner.status === 'loading' && <p>Loading…</p>}
      {owner.status === 'failed' &&
        (isNotFound(owner.error) ? (
          <p>This profile isn&apos;t available.</p>
        ) : (
          <LoadFailed message="Couldn't load this profile." retry={owner.retry} />
        ))}
      {owner.status === 'loaded' && (
        <>
          <p>{owner.data.displayName}</p>
          <p className="hint">{owner.data.city.name}</p>
        </>
      )}
    </section>
  );
}

function MessageOwner({ listingId }: { listingId: string }) {
  const chatService = useChatService();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function start() {
    setPending(true);
    setError(null);
    try {
      const conversation = await chatService.startConversation(listingId);
      if (mounted.current) {
        void navigate(`/inbox/${conversation.id}`);
      }
    } catch (failure) {
      if (!isUnauthorized(failure)) {
        setError(
          isConflict(failure)
            ? "This listing isn't available any more."
            : "Couldn't open the conversation. Try again.",
        );
        setPending(false);
      }
    }
  }

  return (
    <div className="message-owner">
      <button type="button" className="button button-secondary" disabled={pending} onClick={() => void start()}>
        {pending ? 'Opening…' : 'Message owner'}
      </button>
      {error !== null && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function Details({ listing }: { listing: ListingDetail }) {
  usePageTitle(listing.title);
  const { profile } = useLoadedProfile();
  const own = listing.ownerId === profile.id;

  return (
    <article className="listing">
      <Gallery photos={listing.photos} title={listing.title} />
      <h1 tabIndex={-1}>{listing.title}</h1>
      <p>{conditionLabels[listing.condition]}</p>
      {own ? <p className="intro">This is your listing</p> : <p>{distanceText(listing.distanceKm!)}</p>}
      <p className="hint">{listing.city.name}</p>
      <p className="description">{listing.description}</p>
      {!own && (
        <div className="actions">
          <Link className="button button-primary" to={`/listings/${listing.id}/offer`}>
            Make an offer
          </Link>
          <MessageOwner listingId={listing.id} />
        </div>
      )}
      {!own && <Owner id={listing.ownerId} />}
    </article>
  );
}

export function ListingUnavailable() {
  usePageTitle('Listing not available');
  return (
    <>
      <h1 tabIndex={-1}>This listing isn&apos;t available</h1>
      <Link className="inline-link" to="/browse">
        Browse other listings
      </Link>
    </>
  );
}

function Pending({ children }: { children: ReactNode }) {
  usePageTitle('Listing');
  return children;
}

function Loader({ id }: { id: string }) {
  const listingService = useListingService();
  const { profile } = useLoadedProfile();
  const listing = useLoad(() => listingService.getListing(id, profile.city!));

  if (listing.status === 'loaded') {
    return <Details listing={listing.data} />;
  }
  if (listing.status === 'failed' && isNotFound(listing.error)) {
    return <ListingUnavailable />;
  }
  return (
    <Pending>
      {listing.status === 'loading' ? (
        <p>Loading…</p>
      ) : (
        <LoadFailed message="Couldn't load this listing." retry={listing.retry} />
      )}
    </Pending>
  );
}

export default function ListingPage() {
  const id = useParams().id!;
  return uuid.test(id) ? <Loader key={id} id={id} /> : <ListingUnavailable />;
}

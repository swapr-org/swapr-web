import { isNotFound } from './api';
import type { Conversation } from './chatService';
import type { ListingDetail } from './listingService';
import { ListingPhoto } from './listings';
import type { Lookup } from './useLookups';
import type { PublicProfile } from './userService';

const timeFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });

export function Time({ value }: { value: string }) {
  return (
    <time className="hint" dateTime={value}>
      {timeFormat.format(new Date(value))}
    </time>
  );
}

export function otherPersonId({ ownerId, interestedUserId }: Conversation, userId: string): string {
  return ownerId === userId ? interestedUserId : ownerId;
}

export function personName(person: Lookup<PublicProfile> | undefined): string {
  if (person === undefined) {
    return 'Loading…';
  }
  return person.status === 'loaded' ? person.data.displayName : 'Unknown user';
}

export function isGone(listing: Lookup<ListingDetail> | undefined): boolean {
  return listing?.status === 'failed' && isNotFound(listing.error);
}

export function ListingSummary({ listing }: { listing: Lookup<ListingDetail> | undefined }) {
  let title = 'Loading…';
  if (listing?.status === 'loaded') {
    title = listing.data.title;
  } else if (listing !== undefined) {
    title = isGone(listing) ? 'Listing no longer available' : "Couldn't load listing";
  }

  return (
    <>
      {listing === undefined ? (
        <span className="photo" />
      ) : (
        <ListingPhoto url={listing.status === 'loaded' ? listing.data.photos[0]?.url : undefined} alt={title} />
      )}
      <span className="summary-title">{title}</span>
    </>
  );
}

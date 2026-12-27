import { Link } from 'react-router';
import { useChatService, type Conversation, type ConversationPage } from './chatService';
import { ListingSummary, otherPersonId, personName, Time } from './conversations';
import { useListingService, type ListingDetail } from './listingService';
import LoadFailed from './LoadFailed';
import { countText, LoadMore, useLoadMore } from './loadMore';
import { useLoadedProfile } from './profile';
import { useLoad } from './useLoad';
import { useLookups, type Lookup } from './useLookups';
import { usePageTitle } from './usePageTitle';
import { useUserService, type PublicProfile } from './userService';

function Row({ conversation, listing, person }: {
  conversation: Conversation;
  listing: Lookup<ListingDetail> | undefined;
  person: Lookup<PublicProfile> | undefined;
}) {
  const { profile } = useLoadedProfile();
  const latest = conversation.latestMessage;

  return (
    <li>
      <Link className="card inbox-row" to={`/inbox/${conversation.id}`}>
        <ListingSummary listing={listing} />
        <span>{personName(person)}</span>
        <span className="preview">
          {latest === null ? 'No messages yet' : `${latest.senderId === profile.id ? 'You: ' : ''}${latest.body}`}
        </span>
        <Time value={latest?.createdAt ?? conversation.lastActivityAt} />
      </Link>
    </li>
  );
}

function Rows({ first }: { first: ConversationPage }) {
  const chatService = useChatService();
  const listingService = useListingService();
  const userService = useUserService();
  const { profile } = useLoadedProfile();
  const page = useLoadMore(first, chatService.listConversations);
  const listings = useLookups(
    page.items.map((item) => item.listingId),
    (id) => listingService.getListing(id),
  );
  const people = useLookups(
    page.items.map((item) => otherPersonId(item, profile.id)),
    userService.getPublicProfile,
  );

  if (page.items.length === 0) {
    return (
      <div className="empty">
        <p>No conversations yet. Message an owner from a listing to start one.</p>
        <Link className="inline-link" to="/browse">
          Browse nearby items
        </Link>
      </div>
    );
  }
  return (
    <>
      <ul className="rows">
        {page.items.map((item) => (
          <Row
            key={item.id}
            conversation={item}
            listing={listings.get(item.listingId)}
            person={people.get(otherPersonId(item, profile.id))}
          />
        ))}
      </ul>
      <p className="visually-hidden" role="status">
        {page.more.status === 'idle' && page.more.added !== undefined
          ? countText(page.more.added, true, 'conversation')
          : ''}
      </p>
      <LoadMore noun="conversation" {...page} />
    </>
  );
}

export default function InboxPage() {
  usePageTitle('Inbox');
  const chatService = useChatService();
  const first = useLoad(() => chatService.listConversations());

  return (
    <div className="page-list">
      <h1 tabIndex={-1}>Inbox</h1>
      {first.status === 'loading' && <p>Loading…</p>}
      {first.status === 'failed' && <LoadFailed message="Couldn't load your conversations." retry={first.retry} />}
      {first.status === 'loaded' && <Rows first={first.data} />}
    </div>
  );
}

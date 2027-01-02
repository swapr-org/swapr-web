import { useEffect, useRef, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { isNotFound } from './api';
import { messagePageSize, useChatService, type Conversation, type Message } from './chatService';
import Composer from './Composer';
import { isGone, ListingSummary, otherPersonId, personName } from './conversations';
import { useListingService } from './listingService';
import { uuid } from './listings';
import LoadFailed from './LoadFailed';
import { useLoadedProfile } from './profile';
import Timeline from './Timeline';
import { useLoad } from './useLoad';
import { useLookups } from './useLookups';
import { useMessages } from './useMessages';
import { usePageTitle } from './usePageTitle';
import { useUserService } from './userService';

function BackLink() {
  return (
    <Link className="inline-link" to="/inbox">
      Back to inbox
    </Link>
  );
}

function Chat({ conversation, initial }: { conversation: Conversation; initial: Message[] }) {
  const listingService = useListingService();
  const userService = useUserService();
  const { profile } = useLoadedProfile();
  const personId = otherPersonId(conversation, profile.id);
  const listing = useLookups([conversation.listingId], (id) => listingService.getListing(id)).get(
    conversation.listingId,
  );
  const person = useLookups([personId], userService.getPublicProfile).get(personId);
  const name = personName(person);
  const heading = useRef<HTMLHeadingElement>(null);
  usePageTitle(person === undefined ? 'Conversation' : name, false);
  const { messages, failed, addSent } = useMessages(conversation.id, initial);

  useEffect(() => {
    heading.current!.focus();
  }, []);

  return (
    <div className="conversation">
      <BackLink />
      <h1 ref={heading} tabIndex={-1}>
        {name}
      </h1>
      {isGone(listing) ? (
        <div className="listing-row">
          <ListingSummary listing={listing} />
        </div>
      ) : (
        <Link className="listing-row" to={`/listings/${conversation.listingId}`}>
          <ListingSummary listing={listing} />
        </Link>
      )}
      {person === undefined ? <p>Loading…</p> : <Timeline messages={messages} name={name} />}
      {failed && (
        <p className="error" role="alert">
          Couldn&apos;t check for new messages. Trying again…
        </p>
      )}
      <Composer conversationId={conversation.id} onSent={addSent} />
    </div>
  );
}

function Unavailable() {
  usePageTitle('Conversation not available');
  return (
    <>
      <h1 tabIndex={-1}>This conversation isn&apos;t available</h1>
      <BackLink />
    </>
  );
}

function Pending({ children }: { children: ReactNode }) {
  usePageTitle('Conversation');
  return children;
}

function Loader({ id }: { id: string }) {
  const chatService = useChatService();

  async function allMessages() {
    const all: Message[] = [];
    let items: Message[];
    do {
      ({ items } = await chatService.listMessages(id, all.at(-1)?.id));
      all.push(...items);
    } while (items.length === messagePageSize);
    return all;
  }

  const loaded = useLoad(() => Promise.all([chatService.getConversation(id), allMessages()]));

  if (loaded.status === 'loaded') {
    const [conversation, messages] = loaded.data;
    return <Chat conversation={conversation} initial={messages} />;
  }
  if (loaded.status === 'failed' && isNotFound(loaded.error)) {
    return <Unavailable />;
  }
  return (
    <Pending>
      {loaded.status === 'loading' ? (
        <p>Loading…</p>
      ) : (
        <LoadFailed message="Couldn't load this conversation." retry={loaded.retry} />
      )}
    </Pending>
  );
}

export default function ConversationPage() {
  const id = useParams().id!;
  return uuid.test(id) ? <Loader key={id} id={id} /> : <Unavailable />;
}

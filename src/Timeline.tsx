import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import type { Message } from './chatService';
import { Time } from './conversations';
import { useLoadedProfile } from './profile';

const bottomSlackPx = 8;

function Bubble({ message, name }: { message: Message; name: string }) {
  const { profile } = useLoadedProfile();
  if (message.type === 'SYSTEM') {
    return (
      <li className="message message-system">
        <span className="message-body">{message.body}</span>
        <Time value={message.createdAt} />
      </li>
    );
  }
  const own = message.senderId === profile.id;
  return (
    <li className={`message ${own ? 'message-own' : 'message-theirs'}`}>
      <span className="visually-hidden">{own ? 'You' : name}: </span>
      <span className="message-body">{message.body}</span>
      <Time value={message.createdAt} />
    </li>
  );
}

export default function Timeline({ messages, name }: { messages: Message[]; name: string }) {
  const { profile } = useLoadedProfile();
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const seen = useRef(new Set<string>());
  const [unseen, setUnseen] = useState(false);

  function toBottom() {
    box.current!.scrollTop = box.current!.scrollHeight;
    atBottom.current = true;
    setUnseen(false);
  }

  const arrived = useEffectEvent(() => {
    const fresh = messages.filter((message) => !seen.current.has(message.id));
    fresh.forEach((message) => seen.current.add(message.id));
    if (fresh.length === 0) {
      return;
    }
    if (atBottom.current || fresh.some((message) => message.senderId === profile.id)) {
      toBottom();
    } else {
      setUnseen(true);
    }
  });

  useLayoutEffect(() => {
    arrived();
  }, [messages]);

  function scrolled() {
    const { scrollHeight, scrollTop, clientHeight } = box.current!;
    atBottom.current = scrollHeight - scrollTop - clientHeight <= bottomSlackPx;
    if (atBottom.current) {
      setUnseen(false);
    }
  }

  return (
    <>
      <div ref={box} className="timeline" role="log" aria-label="Messages" tabIndex={0} onScroll={scrolled}>
        <ul>
          {messages.map((message) => (
            <Bubble key={message.id} message={message} name={name} />
          ))}
        </ul>
      </div>
      {messages.length === 0 && <p>No messages yet.</p>}
      {unseen && (
        <button
          type="button"
          className="button button-secondary"
          onClick={() => {
            toBottom();
            box.current!.focus();
          }}
        >
          New messages
        </button>
      )}
    </>
  );
}

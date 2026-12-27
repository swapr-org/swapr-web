import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useAuth } from './auth';
import { messagePageSize, useChatService, type Message } from './chatService';

const pollDelayMs = 3000;

export function useMessages(conversationId: string, initial: Message[]) {
  const { refreshAccessToken } = useAuth();
  const chatService = useChatService();
  const [fetched, setFetched] = useState(initial);
  const [sent, setSent] = useState<Message[]>([]);
  const [failed, setFailed] = useState(false);
  const after = useRef(initial.at(-1)?.id);
  const fetchNew = useEffectEvent(async () => {
    await refreshAccessToken();
    return chatService.listMessages(conversationId, after.current);
  });

  useEffect(() => {
    let active = true;
    let polling = false;
    let timer: number | undefined;

    function schedule(delay: number) {
      if (!document.hidden) {
        timer = window.setTimeout(() => void poll(), delay);
      }
    }

    async function poll() {
      polling = true;
      let delay = pollDelayMs;
      try {
        const { items } = await fetchNew();
        if (!active) {
          return;
        }
        after.current = items.at(-1)?.id ?? after.current;
        setFetched((current) => [...current, ...items]);
        setFailed(false);
        if (items.length === messagePageSize) {
          delay = 0;
        }
      } catch {
        if (!active) {
          return;
        }
        setFailed(true);
      }
      polling = false;
      schedule(delay);
    }

    function visibilityChanged() {
      window.clearTimeout(timer);
      if (!polling) {
        schedule(0);
      }
    }

    document.addEventListener('visibilitychange', visibilityChanged);
    schedule(pollDelayMs);
    return () => {
      active = false;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibilityChanged);
    };
  }, []);

  const unfetched = sent.filter((message) => !fetched.some((other) => other.id === message.id));

  return {
    messages: [...fetched, ...unfetched],
    failed,
    addSent: (message: Message) => setSent((current) => [...current, message]),
  };
}

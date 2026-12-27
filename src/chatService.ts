import { useRequest } from './api';
import { useConfig } from './config';

export interface Message {
  id: string;
  conversationId: string;
  type: 'USER' | 'SYSTEM';
  senderId: string | null;
  offerId: string | null;
  body: string;
  createdAt: string;
}

export interface Conversation {
  id: string;
  listingId: string;
  ownerId: string;
  interestedUserId: string;
  createdAt: string;
  lastActivityAt: string;
  latestMessage: Message | null;
}

export interface ConversationPage {
  items: Conversation[];
  nextCursor: string | null;
}

export const messagePageSize = 100;

export function useChatService() {
  const send = useRequest(useConfig().chatServiceUrl);

  return {
    startConversation: (listingId: string) => send<Conversation>('/v1/conversations', 'POST', { listingId }),
    listConversations: (cursor: string | null = null) =>
      send<ConversationPage>(
        `/v1/conversations?${new URLSearchParams({ limit: '20', ...(cursor !== null && { cursor }) })}`,
      ),
    getConversation: (id: string) => send<Conversation>(`/v1/conversations/${id}`),
    listMessages: (id: string, after?: string) =>
      send<{ items: Message[] }>(
        `/v1/conversations/${id}/messages?${new URLSearchParams({
          ...(after !== undefined && { after }),
          limit: String(messagePageSize),
        })}`,
      ),
    sendMessage: (id: string, body: string) => send<Message>(`/v1/conversations/${id}/messages`, 'POST', { body }),
  };
}

import { useRequest } from './api';
import { useConfig } from './config';

export type OfferStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN' | 'CANCELLED' | 'INVALID';

export interface Offer {
  id: string;
  offererId: string;
  recipientId: string;
  listingId: string;
  offeredItemIds: string[];
  requestedItemIds: string[];
  status: OfferStatus;
  createdAt: string;
  updatedAt: string;
}

export interface OfferPage {
  items: Offer[];
  nextCursor: string | null;
}

export interface NewOffer {
  listingId: string;
  offeredItemIds: string[];
  additionalItemIds: string[];
}

export function useTradeService() {
  const send = useRequest(useConfig().tradeServiceUrl);
  const list = (side: 'sent' | 'received', cursor: string | null) =>
    send<OfferPage>(`/v1/offers/${side}?${new URLSearchParams({ limit: '20', ...(cursor !== null && { cursor }) })}`);

  return {
    makeOffer: (offer: NewOffer) => send<Offer>('/v1/offers', 'POST', offer),
    sentOffers: (cursor: string | null = null) => list('sent', cursor),
    receivedOffers: (cursor: string | null = null) => list('received', cursor),
    withdraw: (id: string) => send<Offer>(`/v1/offers/${id}/withdraw`, 'POST'),
  };
}

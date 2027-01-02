import { useRequest } from './api';
import { useConfig } from './config';

export interface FeedPage {
  items: { listingId: string; distanceKm: number }[];
  nextCursor: string | null;
}

export function useFeedService() {
  const send = useRequest(useConfig().feedServiceUrl);

  return {
    getFeed: (cursor: string | null = null) =>
      send<FeedPage>(`/v1/feed?${new URLSearchParams({ limit: '20', ...(cursor !== null && { cursor }) })}`),
  };
}

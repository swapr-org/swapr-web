import { useRequest } from './api';
import { useConfig } from './config';

export type Condition = 'NEW' | 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'POOR';

export interface Photo {
  id: string;
  url: string;
}

interface Listing {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  condition: Condition;
  city: { name: string };
}

export interface NearbyListing extends Listing {
  distanceKm: number;
  coverPhoto: Photo | null;
}

export interface ListingDetail extends Listing {
  distanceKm?: number | null;
  photos: Photo[];
}

export interface NearbyListingPage {
  items: NearbyListing[];
  nextCursor: string | null;
}

export interface Point {
  latitude: number;
  longitude: number;
}

export interface BrowseQuery extends Point {
  radiusKm: number;
  categoryId: string | null;
}

const pageSize = 20;

function parameters(values: Record<string, string | number | null>): string {
  const present = Object.entries(values).filter(([, value]) => value !== null);
  return new URLSearchParams(present.map(([name, value]) => [name, String(value)])).toString();
}

export function useListingService() {
  const send = useRequest(useConfig().listingServiceUrl);

  return {
    browse: ({ latitude, longitude, radiusKm, categoryId }: BrowseQuery, cursor: string | null = null) =>
      send<NearbyListingPage>(
        `/v1/listings?${parameters({ latitude, longitude, radiusKm, limit: pageSize, categoryId, cursor })}`,
      ),
    getListing: (id: string, { latitude, longitude }: Point) =>
      send<ListingDetail>(`/v1/listings/${id}?${parameters({ latitude, longitude })}`),
  };
}

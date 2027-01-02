import { useRequest } from './api';
import { useConfig } from './config';

export type Condition = 'NEW' | 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'POOR';

export interface Photo {
  id: string;
  url: string;
}

export type ValueBand = 'UNDER_25' | 'FROM_25_TO_75' | 'FROM_75_TO_200' | 'FROM_200_TO_500' | 'OVER_500';

export type ListingStatus = 'AVAILABLE' | 'TRADED' | 'WITHDRAWN';

export interface ListingCity {
  name: string;
  region: string | null;
  countryCode: string;
}

export interface OwnListing {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  categoryId: string;
  condition: Condition;
  valueBand: ValueBand;
  status: ListingStatus;
  city: ListingCity;
  photos: Photo[];
}

export interface ListingInput {
  title: string;
  description: string;
  categoryId: string;
  condition: Condition;
  valueBand: ValueBand;
  location?: Point & { city: string; region: string | null; countryCode: string };
}

export interface PhotoUpload {
  photoId: string;
  uploadUrl: string;
  headers: Record<string, string>;
}

export interface OwnListingPage {
  items: OwnListing[];
  nextCursor: string | null;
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

export interface AvailableListingPage {
  items: ListingDetail[];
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

export async function putPhoto({ uploadUrl, headers }: PhotoUpload, photo: Blob): Promise<void> {
  const response = await fetch(uploadUrl, { method: 'PUT', headers, body: photo });
  if (!response.ok) {
    throw new Error('photo upload failed');
  }
}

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
    getListing: (id: string, point?: Point) =>
      send<ListingDetail>(
        `/v1/listings/${id}${point ? `?${parameters({ latitude: point.latitude, longitude: point.longitude })}` : ''}`,
      ),
    create: (input: ListingInput) => send<OwnListing>('/v1/listings', 'POST', input),
    getOwnListing: (id: string) => send<OwnListing>(`/v1/listings/${id}`),
    replace: (id: string, input: ListingInput) => send<OwnListing>(`/v1/listings/${id}`, 'PUT', input),
    requestUpload: (id: string, photo: Blob) =>
      send<PhotoUpload>(`/v1/listings/${id}/photos/uploads`, 'POST', {
        contentType: photo.type,
        sizeBytes: photo.size,
      }),
    setPhotos: (id: string, photoIds: string[]) => send<OwnListing>(`/v1/listings/${id}/photos`, 'PUT', { photoIds }),
    availableListings: (userId: string, cursor: string | null = null) =>
      send<AvailableListingPage>(`/v1/users/${userId}/listings?${parameters({ limit: pageSize, cursor })}`),
    withdraw: (id: string) => send<void>(`/v1/listings/${id}`, 'DELETE'),
    myListings: (cursor: string | null = null) =>
      send<OwnListingPage>(`/v1/listings/me?${parameters({ limit: pageSize, cursor })}`),
  };
}

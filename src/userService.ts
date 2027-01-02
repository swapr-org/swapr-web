import { useRequest } from './api';
import { useConfig } from './config';

export interface City {
  id: string;
  name: string;
  region: string | null;
  countryCode: string;
  latitude: number;
  longitude: number;
}

export interface PublicProfile {
  id: string;
  displayName: string;
  city: { name: string };
}

export interface Profile {
  id: string;
  displayName: string | null;
  radiusKm: number;
  city: City | null;
  onboarded: boolean;
}

export interface CategoryNode {
  id: string;
  name: string;
  leaf: boolean;
  children: CategoryNode[];
}

export interface ProfileUpdate {
  displayName: string;
  cityId: string | null;
  radiusKm: number;
}

export function useUserService() {
  const send = useRequest(useConfig().userServiceUrl);

  return {
    getProfile: () => send<Profile>('/v1/users/me'),
    updateProfile: (update: ProfileUpdate) => send<Profile>('/v1/users/me', 'PUT', update),
    getPublicProfile: (id: string) => send<PublicProfile>(`/v1/users/${id}`),
    getTaxonomy: () => send<CategoryNode[]>('/v1/taxonomy'),
    getInterests: () => send<{ categoryIds: string[] }>('/v1/users/me/interests'),
    replaceInterests: (categoryIds: string[]) =>
      send<{ categoryIds: string[] }>('/v1/users/me/interests', 'PUT', { categoryIds }),
    dismiss: (listingId: string) => send<void>(`/v1/users/me/dismissals/${listingId}`, 'PUT'),
    undoDismiss: (listingId: string) => send<void>(`/v1/users/me/dismissals/${listingId}`, 'DELETE'),
    searchCities: (query: string) => send<City[]>(`/v1/cities?query=${encodeURIComponent(query)}`),
  };
}

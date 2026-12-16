import { useAuth } from './auth';
import { useConfig } from './config';

export interface City {
  id: string;
  name: string;
  region: string | null;
  countryCode: string;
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

export interface FieldError {
  field: string;
  message: string;
}

export type UserServiceErrorKind = 'unauthorized' | 'validation' | 'failure';

export class UserServiceError extends Error {
  readonly kind: UserServiceErrorKind;
  readonly fieldErrors: FieldError[];

  constructor(kind: UserServiceErrorKind, fieldErrors: FieldError[] = []) {
    super(`user-service request failed: ${kind}`);
    this.kind = kind;
    this.fieldErrors = fieldErrors;
  }
}

async function request<T>(baseUrl: string, accessToken: string, path: string, method = 'GET', body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}` };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new UserServiceError('failure');
  }
  if (response.status === 401) {
    throw new UserServiceError('unauthorized');
  }
  const payload: unknown = await response.json().catch(() => undefined);
  if (response.status === 400) {
    const errors = (payload as { errors?: unknown } | undefined)?.errors;
    if (Array.isArray(errors)) {
      throw new UserServiceError('validation', errors as FieldError[]);
    }
  }
  if (!response.ok || payload === undefined) {
    throw new UserServiceError('failure');
  }
  return payload as T;
}

export function getProfile(baseUrl: string, accessToken: string): Promise<Profile> {
  return request(baseUrl, accessToken, '/v1/users/me');
}

export function updateProfile(baseUrl: string, accessToken: string, update: ProfileUpdate): Promise<Profile> {
  return request(baseUrl, accessToken, '/v1/users/me', 'PUT', update);
}

export function searchCities(baseUrl: string, accessToken: string, query: string): Promise<City[]> {
  return request(baseUrl, accessToken, `/v1/cities?query=${encodeURIComponent(query)}`);
}

export function getTaxonomy(baseUrl: string, accessToken: string): Promise<CategoryNode[]> {
  return request(baseUrl, accessToken, '/v1/taxonomy');
}

export function getInterests(baseUrl: string, accessToken: string): Promise<{ categoryIds: string[] }> {
  return request(baseUrl, accessToken, '/v1/users/me/interests');
}

export function replaceInterests(
  baseUrl: string,
  accessToken: string,
  categoryIds: string[],
): Promise<{ categoryIds: string[] }> {
  return request(baseUrl, accessToken, '/v1/users/me/interests', 'PUT', { categoryIds });
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof UserServiceError && error.kind === 'unauthorized';
}

export function useUserService() {
  const { userServiceUrl } = useConfig();
  const { accessToken, signOut } = useAuth();

  async function call<T>(run: (baseUrl: string, token: string) => Promise<T>): Promise<T> {
    try {
      return await run(userServiceUrl, accessToken ?? '');
    } catch (error) {
      if (isUnauthorized(error)) {
        void signOut();
      }
      throw error;
    }
  }

  return {
    getProfile: () => call(getProfile),
    updateProfile: (update: ProfileUpdate) => call((baseUrl, token) => updateProfile(baseUrl, token, update)),
    getTaxonomy: () => call(getTaxonomy),
    getInterests: () => call(getInterests),
    replaceInterests: (categoryIds: string[]) => call((baseUrl, token) => replaceInterests(baseUrl, token, categoryIds)),
    searchCities: (query: string) => call((baseUrl, token) => searchCities(baseUrl, token, query)),
  };
}

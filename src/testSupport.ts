import { render } from '@testing-library/react';
import { createElement } from 'react';
import { vi } from 'vitest';
import App from './App';

export const userServiceUrl = 'https://user-service-qa.onrender.com';
export const listingServiceUrl = 'https://listing-service-qa.onrender.com';

export const validConfig = {
  environment: 'qa',
  supabaseUrl: 'https://qa-project.supabase.co',
  supabaseAnonKey: 'qa-anon-key',
  userServiceUrl,
  listingServiceUrl,
};

export const session = { access_token: 'access-token-1' };

export const zurich = {
  id: 'city-zurich',
  name: 'Zürich',
  region: 'Zurich',
  countryCode: 'CH',
  latitude: 47.3769,
  longitude: 8.5417,
};

export const completeProfile = { id: 'user-1', displayName: 'Ada', radiusKm: 40, city: zurich, onboarded: true };

export type Handler = (init?: RequestInit) => Response | Promise<Response>;

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

export function stubServer(handlers: Record<string, Handler> = {}, config: object = validConfig) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/config.json') {
        return json(config);
      }
      const key = `${init?.method ?? 'GET'} ${url.replace(userServiceUrl, '')}`;
      const handler = handlers[key];
      if (handler === undefined) {
        throw new Error(`Unexpected request ${key}`);
      }
      return handler(init);
    }),
  );
}

export function renderAt(path: string) {
  window.history.pushState({}, '', path);
  render(createElement(App));
}

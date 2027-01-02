import { fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { vi } from 'vitest';
import App from './App';

export const userServiceUrl = 'https://user-service-qa.onrender.com';
export const listingServiceUrl = 'https://listing-service-qa.onrender.com';
export const chatServiceUrl = 'https://chat-service-qa.onrender.com';

export const feedServiceUrl = 'https://feed-service-qa.onrender.com';
export const tradeServiceUrl = 'https://trade-service-qa.onrender.com';

export const validConfig = {
  environment: 'qa',
  supabaseUrl: 'https://qa-project.supabase.co',
  supabaseAnonKey: 'qa-anon-key',
  userServiceUrl,
  listingServiceUrl,
  chatServiceUrl,
  feedServiceUrl,
  tradeServiceUrl,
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

export const feedKey = `GET ${feedServiceUrl}/v1/feed?limit=20`;

const emptyFeed: Handler = () => json({ items: [], nextCursor: null });

export function stubServer(handlers: Record<string, Handler> = {}, config: object = validConfig) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/config.json') {
        return json(config);
      }
      const key = `${init?.method ?? 'GET'} ${url.replace(userServiceUrl, '')}`;
      const handler = handlers[key] ?? (key === feedKey ? emptyFeed : undefined);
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

export function requested(): string[] {
  return vi.mocked(fetch).mock.calls.map(([input]) => String(input));
}

export function deferred() {
  let resolve: (response: Response) => void = () => {};
  const response = new Promise<Response>((done) => (resolve = done));
  return { handler: () => response, resolve: (body: unknown, status = 200) => resolve(json(body, status)) };
}

export function choose(label: string, value: string) {
  fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } });
}

export function selected(label: string) {
  return screen.getByRole<HTMLSelectElement>('combobox', { name: label }).value;
}

function node(id: string, name: string, children: object[] = []) {
  return { id, name, leaf: children.length === 0, children };
}

export const taxonomy = [
  node('electronics', 'Electronics', [node('phones', 'Phones', [node('smartphones', 'Smartphones')])]),
  node('books', 'Books', [node('fiction', 'Fiction')]),
];

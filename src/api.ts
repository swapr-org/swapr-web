import { useAuth } from './auth';

export interface FieldError {
  field: string;
  message: string;
}

export type ServiceErrorKind = 'unauthorized' | 'validation' | 'notFound' | 'conflict' | 'failure';

export class ServiceError extends Error {
  readonly kind: ServiceErrorKind;
  readonly fieldErrors: FieldError[];
  readonly itemIds: string[];

  constructor(kind: ServiceErrorKind, fieldErrors: FieldError[] = [], itemIds: string[] = []) {
    super(`service request failed: ${kind}`);
    this.kind = kind;
    this.fieldErrors = fieldErrors;
    this.itemIds = itemIds;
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
    throw new ServiceError('failure');
  }
  if (response.status === 401) {
    throw new ServiceError('unauthorized');
  }
  if (response.status === 404) {
    throw new ServiceError('notFound');
  }
  if (response.status === 204) {
    return undefined as T;
  }
  const payload: unknown = await response.json().catch(() => undefined);
  if (response.status === 409) {
    const itemIds = (payload as { itemIds?: unknown } | undefined)?.itemIds;
    throw new ServiceError('conflict', [], Array.isArray(itemIds) ? (itemIds as string[]) : []);
  }
  if (response.status === 400) {
    const errors = (payload as { errors?: unknown } | undefined)?.errors;
    if (Array.isArray(errors)) {
      throw new ServiceError('validation', errors as FieldError[]);
    }
  }
  if (!response.ok || payload === undefined) {
    throw new ServiceError('failure');
  }
  return payload as T;
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ServiceError && error.kind === 'unauthorized';
}

export function isNotFound(error: unknown): boolean {
  return error instanceof ServiceError && error.kind === 'notFound';
}

export function isConflict(error: unknown): boolean {
  return error instanceof ServiceError && error.kind === 'conflict';
}

export function useRequest(baseUrl: string) {
  const { currentAccessToken, signOut } = useAuth();

  return async function send<T>(path: string, method?: string, body?: unknown): Promise<T> {
    try {
      return await request<T>(baseUrl, currentAccessToken() ?? '', path, method, body);
    } catch (error) {
      if (isUnauthorized(error)) {
        void signOut();
      }
      throw error;
    }
  };
}

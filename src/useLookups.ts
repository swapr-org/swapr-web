import { useEffect, useEffectEvent, useRef, useState } from 'react';

export type Lookup<T> = { status: 'loaded'; data: T } | { status: 'failed'; error: unknown };

export function useLookups<T>(ids: string[], fetchOne: (id: string) => Promise<T>) {
  const [results, setResults] = useState<ReadonlyMap<string, Lookup<T>>>(new Map());
  const requested = useRef(new Set<string>());
  const run = useEffectEvent(fetchOne);

  useEffect(() => {
    const store = (id: string, result: Lookup<T>) => setResults((current) => new Map(current).set(id, result));
    for (const id of ids) {
      if (!requested.current.has(id)) {
        requested.current.add(id);
        run(id).then(
          (data) => store(id, { status: 'loaded', data }),
          (error: unknown) => store(id, { status: 'failed', error }),
        );
      }
    }
  });

  return results;
}

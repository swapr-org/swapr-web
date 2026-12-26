import { useEffect, useEffectEvent, useState } from 'react';
import { isUnauthorized } from './api';

type State<T> = { status: 'loading' } | { status: 'failed'; error: unknown } | { status: 'loaded'; data: T };

export function useLoad<T>(load: () => Promise<T>) {
  const [state, setState] = useState<State<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const run = useEffectEvent(load);

  useEffect(() => {
    let active = true;
    run().then(
      (data) => active && setState({ status: 'loaded', data }),
      (error: unknown) => active && !isUnauthorized(error) && setState({ status: 'failed', error }),
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  function retry() {
    setState({ status: 'loading' });
    setAttempt((current) => current + 1);
  }

  return { ...state, retry };
}

import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { isUnauthorized } from './api';
import { useUserService } from './userService';

interface Latest {
  id: string;
  title: string;
  undoing: boolean;
  undoFailed: boolean;
}

export function useDismissals() {
  const userService = useUserService();
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [latest, setLatest] = useState<Latest | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const latestId = useRef<string | null>(null);
  const saved = useRef(new Map<string, Promise<boolean>>());
  const cards = useRef(new Map<string, HTMLElement>());
  const bar = useRef<HTMLDivElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    undoButton.current?.focus();
  }, [latest?.id]);

  function cardRef(id: string) {
    return (card: HTMLElement | null) => {
      cards.current.set(id, card!);
      return () => {
        cards.current.delete(id);
      };
    };
  }

  function focusCard(id: string) {
    cards.current.get(id)?.querySelector('a')?.focus();
  }

  function restore(id: string) {
    setDismissed((current) => new Set([...current].filter((other) => other !== id)));
  }

  function dismissFailed(id: string, title: string) {
    const ownsBar = latestId.current === id;
    const hadFocus = ownsBar && bar.current?.contains(document.activeElement);
    flushSync(() => {
      restore(id);
      setFailure(`Couldn't dismiss ${title}. Try again.`);
      if (ownsBar) {
        latestId.current = null;
        setLatest(null);
      }
    });
    if (hadFocus) {
      focusCard(id);
    }
  }

  function dismiss(id: string, title: string) {
    latestId.current = id;
    setLatest({ id, title, undoing: false, undoFailed: false });
    setFailure(null);
    setDismissed((current) => new Set(current).add(id));
    saved.current.set(
      id,
      userService.dismiss(id).then(
        () => true,
        (error: unknown) => {
          if (!isUnauthorized(error)) {
            dismissFailed(id, title);
          }
          return false;
        },
      ),
    );
  }

  async function undo({ id, title, undoing }: Latest) {
    if (undoing) {
      return;
    }
    setLatest({ id, title, undoing: true, undoFailed: false });
    if (!(await saved.current.get(id))) {
      return;
    }
    try {
      await userService.undoDismiss(id);
    } catch (error) {
      if (isUnauthorized(error)) {
        return;
      }
      if (latestId.current === id) {
        setLatest({ id, title, undoing: false, undoFailed: true });
      } else {
        setFailure(`Couldn't undo dismissing ${title}.`);
      }
      return;
    }
    const ownsBar = latestId.current === id;
    flushSync(() => {
      restore(id);
      if (ownsBar) {
        latestId.current = null;
        setLatest(null);
        setFailure(null);
      }
    });
    if (ownsBar) {
      focusCard(id);
    }
  }

  const undoBar = (
    <div ref={bar} className={latest !== null || failure !== null ? 'undo-bar' : undefined}>
      <div role="status">
        {failure !== null && <p className="error">{failure}</p>}
        {latest !== null && <p>Dismissed {latest.title}</p>}
        {latest?.undoFailed && <p className="error">Couldn&apos;t undo. Try again.</p>}
      </div>
      {latest !== null && (
        <button
          ref={undoButton}
          type="button"
          className="button button-secondary"
          aria-disabled={latest.undoing}
          onClick={() => void undo(latest)}
        >
          {latest.undoing ? 'Undoing…' : 'Undo'}
        </button>
      )}
    </div>
  );

  return { dismissed, dismiss, cardRef, undoBar };
}

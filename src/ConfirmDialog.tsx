import { useEffect, useRef, useState } from 'react';
import { isUnauthorized } from './api';

export default function ConfirmDialog<T>({
  question,
  confirmLabel,
  pendingLabel,
  keepLabel,
  failureText,
  confirm,
  confirmed,
  isRefusal,
  refused,
  close,
}: {
  question: string;
  confirmLabel: string;
  pendingLabel: string;
  keepLabel: string;
  failureText: string;
  confirm: () => Promise<T>;
  confirmed: (result: T) => void;
  isRefusal: (error: unknown) => boolean;
  refused: () => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!dialog.current!.open) {
      dialog.current!.showModal();
    }
  }, []);

  async function run() {
    setPending(true);
    setFailed(false);
    try {
      confirmed(await confirm());
    } catch (error) {
      if (isRefusal(error)) {
        refused();
      } else if (!isUnauthorized(error)) {
        setFailed(true);
        setPending(false);
      }
    }
  }

  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby="confirm-question"
      onClose={close}
      onCancel={(event) => {
        if (pending) {
          event.preventDefault();
        }
      }}
    >
      <p id="confirm-question">{question}</p>
      {failed && (
        <p className="error" role="alert">
          {failureText}
        </p>
      )}
      <div className="actions">
        <button type="button" className="button button-danger" disabled={pending} onClick={() => void run()}>
          {pending ? pendingLabel : confirmLabel}
        </button>
        <button
          type="button"
          className="button button-secondary"
          disabled={pending}
          onClick={() => dialog.current!.close()}
        >
          {keepLabel}
        </button>
      </div>
    </dialog>
  );
}

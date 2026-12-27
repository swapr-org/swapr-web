import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { isUnauthorized } from './api';
import { useChatService, type Message } from './chatService';
import { describedBy } from './describedBy';

const maxLength = 2000;

export default function Composer({ conversationId, onSent }: {
  conversationId: string;
  onSent: (message: Message) => void;
}) {
  const chatService = useChatService();
  const box = useRef<HTMLTextAreaElement>(null);
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function send() {
    if (pending) {
      return;
    }
    if (body.trim() === '') {
      setError('Type a message to send.');
      return;
    }
    if (body.length > maxLength) {
      setError(`Keep your message to ${maxLength} characters or fewer.`);
      return;
    }
    setPending(true);
    setError(null);
    try {
      onSent(await chatService.sendMessage(conversationId, body));
      setBody('');
      box.current?.focus();
    } catch (failure) {
      if (!isUnauthorized(failure)) {
        setError("Couldn't send your message. Try again.");
      }
    }
    setPending(false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send();
  }

  function keyDown(event: KeyboardEvent) {
    const composing = event.nativeEvent.isComposing || event.keyCode === 229;
    if (event.key === 'Enter' && !event.shiftKey && !composing) {
      event.preventDefault();
      void send();
    }
  }

  return (
    <form className="form composer" noValidate onSubmit={submit}>
      <div className="field">
        <label htmlFor="message">Message</label>
        <textarea
          id="message"
          ref={box}
          rows={3}
          value={body}
          readOnly={pending}
          aria-invalid={error !== null}
          aria-describedby={describedBy('message-hint', error !== null && 'message-error')}
          onChange={(event) => {
            setBody(event.target.value);
            setError(null);
          }}
          onKeyDown={keyDown}
        />
        <p id="message-hint" className="hint">
          Up to {maxLength} characters
        </p>
        {error !== null && (
          <p id="message-error" className="error" role="alert">
            {error}
          </p>
        )}
      </div>
      <button type="submit" className="button button-primary" disabled={pending}>
        {pending ? 'Sending…' : 'Send'}
      </button>
    </form>
  );
}

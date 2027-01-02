import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { describedBy } from './describedBy';
import { toJpeg } from './photoConversion';

const maxPhotos = 8;
const maxBytes = 5 * 1024 * 1024;

export interface FormPhoto {
  key: string;
  blob?: Blob;
  url?: string;
  id?: string;
  attached?: boolean;
  failed?: boolean;
}

function Preview({ photo, alt }: { photo: FormPhoto; alt: string }) {
  const { blob, url } = photo;
  const show = useCallback(
    (image: HTMLImageElement) => {
      const source = blob === undefined ? url! : URL.createObjectURL(blob);
      image.src = source;
      return () => {
        if (blob !== undefined) {
          URL.revokeObjectURL(source);
        }
      };
    },
    [blob, url],
  );
  return <img ref={show} className="photo" alt={alt} />;
}

interface Props {
  photos: FormPhoto[];
  error: string | undefined;
  disabled: boolean;
  onChange: (change: (photos: FormPhoto[]) => FormPhoto[]) => void;
  onAdding: (adding: boolean) => void;
}

export default function PhotoField({ photos, error, disabled, onChange, onAdding }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [focusTarget, setFocusTarget] = useState<{ ids: string[] } | null>(null);

  useEffect(() => {
    const target = focusTarget?.ids
      .map((id) => document.getElementById(id) as HTMLButtonElement | null)
      .find((button) => button !== null && !button.disabled);
    target?.focus();
  }, [focusTarget]);

  async function add(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    setAdding(true);
    onAdding(true);
    const added: FormPhoto[] = [];
    const found: string[] = [];
    let remaining = maxPhotos - photos.length;
    for (const file of files) {
      try {
        const blob = await toJpeg(file);
        if (blob.size > maxBytes) {
          found.push(`${file.name} is too large, even after resizing. Choose a different photo.`);
        } else if (remaining > 0) {
          remaining--;
          added.push({ key: crypto.randomUUID(), blob });
        } else {
          found.push(`You can add up to ${maxPhotos} photos, so some weren't added.`);
          break;
        }
      } catch {
        found.push(`Couldn't read ${file.name}. Choose a JPEG, PNG or WebP image.`);
      }
    }
    onChange((current) => [...current, ...added]);
    setProblems(found);
    setAdding(false);
    onAdding(false);
  }

  function move(index: number, by: -1 | 1) {
    const { key } = photos[index];
    onChange((current) => {
      const next = [...current];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });
    const [same, other] = by === -1 ? ['earlier', 'later'] : ['later', 'earlier'];
    setFocusTarget({ ids: [`${same}-${key}`, `${other}-${key}`] });
  }

  function remove(index: number) {
    const neighbour = photos[index + 1] ?? photos[index - 1];
    onChange((current) => current.filter((_, position) => position !== index));
    setProblems([]);
    setFocusTarget({ ids: neighbour === undefined ? ['add-photos'] : [`remove-${neighbour.key}`] });
  }

  return (
    <fieldset className="field plain-fieldset photos-field">
      <legend>Photos</legend>
      <p id="photos-hint" className="hint">
        1 to {maxPhotos} photos
      </p>
      {photos.length > 0 && (
        <ul className="photo-grid">
          {photos.map((photo, index) => (
            <li key={photo.key}>
              <Preview photo={photo} alt={`Photo ${index + 1}`} />
              {index === 0 && <span className="cover">Cover</span>}
              {photo.failed && <span className="error">Not added</span>}
              <button
                type="button"
                id={`earlier-${photo.key}`}
                className="button button-secondary"
                aria-label={`Move earlier, photo ${index + 1}`}
                disabled={disabled || index === 0}
                onClick={() => move(index, -1)}
              >
                Move earlier
              </button>
              <button
                type="button"
                id={`later-${photo.key}`}
                className="button button-secondary"
                aria-label={`Move later, photo ${index + 1}`}
                disabled={disabled || index === photos.length - 1}
                onClick={() => move(index, 1)}
              >
                Move later
              </button>
              <button
                type="button"
                id={`remove-${photo.key}`}
                className="button button-secondary"
                aria-label={`Remove photo ${index + 1}`}
                disabled={disabled}
                onClick={() => remove(index)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="hint" role="status">
        {photos.length} of {maxPhotos} photos
      </p>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept="image/jpeg,image/png,image/webp"
        aria-label="Photo files"
        onChange={(event) => void add(event)}
      />
      <button
        type="button"
        id="add-photos"
        className="button button-secondary"
        aria-describedby={describedBy('photos-hint', error !== undefined && 'photos-error')}
        disabled={disabled || adding || photos.length >= maxPhotos}
        onClick={() => input.current!.click()}
      >
        {adding ? 'Adding photos…' : 'Add photos'}
      </button>
      <div aria-live="polite">
        {problems.map((problem, position) => (
          <p key={position} className="error">
            {problem}
          </p>
        ))}
      </div>
      {error !== undefined && (
        <p id="photos-error" className="error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { isUnauthorized } from './api';
import { describedBy } from './describedBy';
import { cityLabel } from './listings';
import { useUserService, type City } from './userService';

const minimumQueryLength = 2;
const searchDelayMs = 300;

export const cityUnpicked = 'Pick your city from the list.';

type SearchState = { status: 'idle' } | { status: 'searching' } | { status: 'done'; count: number } | { status: 'failed' };

function countText(count: number): string {
  if (count === 0) {
    return 'No cities found';
  }
  return count === 1 ? '1 city found' : `${count} cities found`;
}

interface Props {
  text: string;
  picked: boolean;
  error: string | undefined;
  hint?: string;
  onChange: (text: string, city: City | null) => void;
  onError: (message: string) => void;
}

export default function CitySearch({ text, picked, error, hint, onChange, onError }: Props) {
  const userService = useUserService();
  const [results, setResults] = useState<City[]>([]);
  const [listOpen, setListOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [search, setSearch] = useState<SearchState>({ status: 'idle' });
  const searchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latestSearch = useRef(0);

  useEffect(() => () => clearTimeout(searchTimer.current), []);

  function closeSearch() {
    setResults([]);
    setListOpen(false);
    setActiveIndex(-1);
    setSearch({ status: 'idle' });
  }

  function handleChange(value: string) {
    onChange(value, null);
    closeSearch();
    clearTimeout(searchTimer.current);
    const current = ++latestSearch.current;
    const query = value.trim();
    if (query.length < minimumQueryLength) {
      return;
    }
    searchTimer.current = setTimeout(() => {
      setSearch({ status: 'searching' });
      userService.searchCities(query).then(
        (cities) => {
          if (current === latestSearch.current) {
            setResults(cities);
            setListOpen(cities.length > 0);
            setSearch({ status: 'done', count: cities.length });
          }
        },
        (failure: unknown) => {
          if (current === latestSearch.current && !isUnauthorized(failure)) {
            setSearch({ status: 'failed' });
          }
        },
      );
    }, searchDelayMs);
  }

  function pick(city: City) {
    clearTimeout(searchTimer.current);
    latestSearch.current++;
    closeSearch();
    onChange(cityLabel(city), city);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!listOpen) {
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((activeIndex + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex(activeIndex <= 0 ? results.length - 1 : activeIndex - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      pick(results[Math.max(activeIndex, 0)]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setListOpen(false);
      setActiveIndex(-1);
    }
  }

  function handleBlur() {
    setListOpen(false);
    setActiveIndex(-1);
    if (!picked && text.trim() !== '') {
      onError(cityUnpicked);
    }
  }

  const activeOption = activeIndex >= 0 ? `city-option-${results[activeIndex].id}` : undefined;
  const searchStatus =
    search.status === 'searching'
      ? 'Searching…'
      : search.status === 'done'
        ? countText(search.count)
        : search.status === 'failed'
          ? 'City search failed. Try again.'
          : '';

  return (
    <div className="field">
      <label htmlFor="city">City</label>
      <input
        id="city"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={listOpen}
        aria-controls="city-listbox"
        aria-activedescendant={activeOption}
        aria-invalid={error !== undefined || undefined}
        autoComplete="off"
        value={text}
        aria-describedby={describedBy(
          hint !== undefined && 'city-hint',
          error !== undefined && 'city-error',
          searchStatus !== '' && 'city-status',
        )}
        onChange={(event) => handleChange(event.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
      />
      {hint !== undefined && (
        <p id="city-hint" className="hint">
          {hint}
        </p>
      )}
      <ul id="city-listbox" role="listbox" aria-label="City suggestions" className="city-results" hidden={!listOpen}>
        {results.map((result, position) => (
          <li
            key={result.id}
            id={`city-option-${result.id}`}
            role="option"
            aria-selected={position === activeIndex}
            className={position === activeIndex ? 'active' : undefined}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(result)}
          >
            {cityLabel(result)}
          </li>
        ))}
      </ul>
      <p id="city-status" className={search.status === 'failed' ? 'error' : 'hint'} aria-live="polite">
        {searchStatus}
      </p>
      {error !== undefined && (
        <p id="city-error" className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

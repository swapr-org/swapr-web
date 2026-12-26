import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { isComplete, useLoadedProfile } from './profile';
import { isUnauthorized, ServiceError } from './api';
import { useUserService, type City } from './userService';
import { usePageTitle } from './usePageTitle';

const minimumQueryLength = 2;
const searchDelayMs = 300;
const maxNameLength = 50;
const formFields = ['displayName', 'cityId', 'radiusKm'] as const;

type FormField = (typeof formFields)[number];
type FieldErrors = Partial<Record<FormField, string>>;
type SearchState = { status: 'idle' } | { status: 'searching' } | { status: 'done'; count: number } | { status: 'failed' };

const nameEmpty = 'Enter your display name.';
const nameTooLong = `Keep your display name to ${maxNameLength} characters or fewer.`;
const cityEmpty = 'Enter your city and pick it from the list.';
const cityUnpicked = 'Pick your city from the list.';
const radiusInvalid = 'Pick a search radius from 1 to 100 km.';

const inputIds: Record<FormField, string> = { displayName: 'display-name', cityId: 'city', radiusKm: 'radius' };

function cityLabel(city: City): string {
  return [city.name, city.region, city.countryCode].filter((part) => part !== null).join(', ');
}

function isFormField(field: string): field is FormField {
  return (formFields as readonly string[]).includes(field);
}

function describedBy(...ids: (string | false)[]): string | undefined {
  const present = ids.filter((id) => id !== false);
  return present.length > 0 ? present.join(' ') : undefined;
}

function serverFieldError(field: FormField, message: string): string {
  if (field === 'displayName') {
    return /character/i.test(message) ? nameTooLong : nameEmpty;
  }
  return field === 'cityId' ? cityUnpicked : radiusInvalid;
}

function countText(count: number): string {
  if (count === 0) {
    return 'No cities found';
  }
  return count === 1 ? '1 city found' : `${count} cities found`;
}

export default function ProfilePage() {
  usePageTitle('Profile');
  const userService = useUserService();
  const { profile, replace } = useLoadedProfile();
  const navigate = useNavigate();
  const interestsSaved = (useLocation().state as { interestsSaved?: boolean } | null)?.interestsSaved === true;
  const [displayName, setDisplayName] = useState(profile.displayName ?? '');
  const [cityText, setCityText] = useState(profile.city === null ? '' : cityLabel(profile.city));
  const [city, setCity] = useState(profile.city);
  const [results, setResults] = useState<City[]>([]);
  const [listOpen, setListOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [search, setSearch] = useState<SearchState>({ status: 'idle' });
  const [radiusKm, setRadiusKm] = useState(profile.radiusKm);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [focusTarget, setFocusTarget] = useState<{ field: FormField } | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latestSearch = useRef(0);
  const complete = isComplete(profile);

  useEffect(() => () => clearTimeout(searchTimer.current), []);

  useEffect(() => {
    if (focusTarget !== null) {
      document.getElementById(inputIds[focusTarget.field])?.focus();
    }
  }, [focusTarget]);

  function clearError(field: FormField) {
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  }

  function handleCityChange(text: string) {
    setCityText(text);
    setCity(null);
    setResults([]);
    setListOpen(false);
    setActiveIndex(-1);
    setSearch({ status: 'idle' });
    clearError('cityId');
    clearTimeout(searchTimer.current);
    const current = ++latestSearch.current;
    const query = text.trim();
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
        (error: unknown) => {
          if (current === latestSearch.current && !isUnauthorized(error)) {
            setSearch({ status: 'failed' });
          }
        },
      );
    }, searchDelayMs);
  }

  function pickCity(picked: City) {
    clearTimeout(searchTimer.current);
    latestSearch.current++;
    setCity(picked);
    setCityText(cityLabel(picked));
    setResults([]);
    setListOpen(false);
    setActiveIndex(-1);
    setSearch({ status: 'idle' });
    clearError('cityId');
  }

  function handleCityKeyDown(event: KeyboardEvent<HTMLInputElement>) {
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
      pickCity(results[Math.max(activeIndex, 0)]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setListOpen(false);
      setActiveIndex(-1);
    }
  }

  function handleCityBlur() {
    setListOpen(false);
    setActiveIndex(-1);
    if (city === null && cityText.trim() !== '') {
      setFieldErrors((current) => ({ ...current, cityId: cityUnpicked }));
    }
  }

  function validate(): FieldErrors {
    const errors: FieldErrors = {};
    const name = displayName.trim();
    if (name === '') {
      errors.displayName = nameEmpty;
    } else if (name.length > maxNameLength) {
      errors.displayName = nameTooLong;
    }
    if (city === null) {
      errors.cityId = cityText.trim() === '' ? cityEmpty : cityUnpicked;
    }
    return errors;
  }

  function showSaveError(error: unknown) {
    if (isUnauthorized(error)) {
      return;
    }
    const errors = error instanceof ServiceError ? error.fieldErrors : [];
    const placed: FieldErrors = {};
    for (const { field, message } of errors) {
      if (isFormField(field)) {
        placed[field] = serverFieldError(field, message);
      }
    }
    setFieldErrors(placed);
    const first = formFields.find((field) => placed[field] !== undefined);
    if (first !== undefined) {
      setFocusTarget({ field: first });
    }
    setSaveFailed(errors.length === 0 || errors.some(({ field }) => !isFormField(field)));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    setSaveFailed(false);
    const errors = validate();
    const first = formFields.find((field) => errors[field] !== undefined);
    if (first !== undefined) {
      setFieldErrors(errors);
      setFocusTarget({ field: first });
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      const updated = await userService.updateProfile({ displayName, cityId: city?.id ?? null, radiusKm });
      replace(updated);
      if (complete) {
        setSaved(true);
      } else {
        navigate('/');
      }
    } catch (error) {
      showSaveError(error);
    } finally {
      setSaving(false);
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
    <div className="narrow">
      <h1 tabIndex={-1}>Profile</h1>
      {!complete && (
        <p className="intro">
          One more step: tell us your name and where you are so we can show items near you.
        </p>
      )}
      {interestsSaved && <p role="status">Interests saved</p>}
      <form className="form" onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="display-name">Display name</label>
          <input
            id="display-name"
            value={displayName}
            aria-invalid={fieldErrors.displayName !== undefined || undefined}
            aria-describedby={describedBy(fieldErrors.displayName !== undefined && 'display-name-error')}
            onChange={(event) => {
              setDisplayName(event.target.value);
              clearError('displayName');
            }}
          />
          {fieldErrors.displayName !== undefined && (
            <p id="display-name-error" className="error" role="alert">
              {fieldErrors.displayName}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor="city">City</label>
          <input
            id="city"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={listOpen}
            aria-controls="city-listbox"
            aria-activedescendant={activeOption}
            aria-invalid={fieldErrors.cityId !== undefined || undefined}
            autoComplete="off"
            value={cityText}
            aria-describedby={describedBy(fieldErrors.cityId !== undefined && 'city-error', 'city-status')}
            onChange={(event) => handleCityChange(event.target.value)}
            onKeyDown={handleCityKeyDown}
            onBlur={handleCityBlur}
          />
          <ul id="city-listbox" role="listbox" aria-label="City suggestions" className="city-results" hidden={!listOpen}>
            {results.map((result, position) => (
              <li
                key={result.id}
                id={`city-option-${result.id}`}
                role="option"
                aria-selected={position === activeIndex}
                className={position === activeIndex ? 'active' : undefined}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pickCity(result)}
              >
                {cityLabel(result)}
              </li>
            ))}
          </ul>
          <p id="city-status" className={search.status === 'failed' ? 'error' : 'hint'} aria-live="polite">
            {searchStatus}
          </p>
          {fieldErrors.cityId !== undefined && (
            <p id="city-error" className="error" role="alert">
              {fieldErrors.cityId}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor="radius">Search radius</label>
          <div className="radius">
            <input
              id="radius"
              type="range"
              min={1}
              max={100}
              step={1}
              value={radiusKm}
              aria-invalid={fieldErrors.radiusKm !== undefined || undefined}
              aria-describedby={describedBy(fieldErrors.radiusKm !== undefined && 'radius-error')}
              onChange={(event) => {
                setRadiusKm(Number(event.target.value));
                clearError('radiusKm');
              }}
            />
            <output htmlFor="radius">{radiusKm} km</output>
          </div>
          {fieldErrors.radiusKm !== undefined && (
            <p id="radius-error" className="error" role="alert">
              {fieldErrors.radiusKm}
            </p>
          )}
        </div>
        {saveFailed && (
          <p className="error" role="alert">
            Couldn&apos;t save your profile. Try again.
          </p>
        )}
        <button type="submit" className="button button-primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save profile'}
        </button>
        {saved && <p role="status">Saved</p>}
      </form>
      <section className="interests" aria-labelledby="interests-heading">
        <h2 id="interests-heading">Interests</h2>
        <p>Choose the kinds of items you want to see.</p>
        <Link className="button button-secondary" to="/onboarding">
          Edit interests
        </Link>
      </section>
    </div>
  );
}

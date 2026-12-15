import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { isComplete, useLoadedProfile } from './profile';
import { isUnauthorized, UserServiceError, useUserService, type City } from './userService';

const minimumQueryLength = 2;
const searchDelayMs = 300;
const formFields = ['displayName', 'cityId', 'radiusKm'] as const;

type FormField = (typeof formFields)[number];
type FieldErrors = Partial<Record<FormField, string>>;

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

export default function ProfilePage() {
  const userService = useUserService();
  const { profile, replace } = useLoadedProfile();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState(profile.displayName ?? '');
  const [cityText, setCityText] = useState(profile.city === null ? '' : cityLabel(profile.city));
  const [city, setCity] = useState(profile.city);
  const [results, setResults] = useState<City[]>([]);
  const [searchFailed, setSearchFailed] = useState(false);
  const [radiusKm, setRadiusKm] = useState(profile.radiusKm);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [saveFailed, setSaveFailed] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latestSearch = useRef(0);

  useEffect(() => () => clearTimeout(searchTimer.current), []);

  function handleCityChange(text: string) {
    setCityText(text);
    setCity(null);
    setResults([]);
    setSearchFailed(false);
    clearTimeout(searchTimer.current);
    const search = ++latestSearch.current;
    const query = text.trim();
    if (query.length < minimumQueryLength) {
      return;
    }
    searchTimer.current = setTimeout(() => {
      userService.searchCities(query).then(
        (cities) => search === latestSearch.current && setResults(cities),
        (error: unknown) => search === latestSearch.current && !isUnauthorized(error) && setSearchFailed(true),
      );
    }, searchDelayMs);
  }

  function pickCity(picked: City) {
    clearTimeout(searchTimer.current);
    latestSearch.current++;
    setCity(picked);
    setCityText(cityLabel(picked));
    setResults([]);
  }

  function showSaveError(error: unknown) {
    if (isUnauthorized(error)) {
      return;
    }
    const errors = error instanceof UserServiceError ? error.fieldErrors : [];
    const placed: FieldErrors = {};
    for (const { field, message } of errors) {
      if (isFormField(field)) {
        placed[field] = message;
      }
    }
    setFieldErrors(placed);
    setSaveFailed(errors.length === 0 || errors.some(({ field }) => !isFormField(field)));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setSaved(false);
    setFieldErrors({});
    setSaveFailed(false);
    try {
      const updated = await userService.updateProfile({ displayName, cityId: city?.id ?? null, radiusKm });
      replace(updated);
      if (isComplete(profile)) {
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

  return (
    <div className="narrow">
      <h1>Profile</h1>
      <form className="form" onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="display-name">Display name</label>
          <input
            id="display-name"
            value={displayName}
            aria-describedby={describedBy(fieldErrors.displayName !== undefined && 'display-name-error')}
            onChange={(event) => setDisplayName(event.target.value)}
          />
          {fieldErrors.displayName !== undefined && (
            <p id="display-name-error" className="error">
              {fieldErrors.displayName}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor="city">City</label>
          <input
            id="city"
            autoComplete="off"
            value={cityText}
            aria-describedby={describedBy(
              fieldErrors.cityId !== undefined && 'city-error',
              searchFailed && 'city-search-error',
            )}
            onChange={(event) => handleCityChange(event.target.value)}
          />
          {results.length > 0 && (
            <ul className="city-results">
              {results.map((result) => (
                <li key={result.id}>
                  <button type="button" onClick={() => pickCity(result)}>
                    {cityLabel(result)}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {searchFailed && (
            <p id="city-search-error" className="error">
              City search failed. Try again.
            </p>
          )}
          {fieldErrors.cityId !== undefined && (
            <p id="city-error" className="error">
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
              aria-describedby={describedBy(fieldErrors.radiusKm !== undefined && 'radius-error')}
              onChange={(event) => setRadiusKm(Number(event.target.value))}
            />
            <output htmlFor="radius">{radiusKm} km</output>
          </div>
          {fieldErrors.radiusKm !== undefined && (
            <p id="radius-error" className="error">
              {fieldErrors.radiusKm}
            </p>
          )}
        </div>
        {saveFailed && (
          <p className="error" role="alert">
            Couldn&apos;t save your profile. Try again.
          </p>
        )}
        <button type="submit" disabled={saving}>
          Save
        </button>
        {saved && <p role="status">Saved</p>}
      </form>
      <Link to="/onboarding">Redo interests questionnaire</Link>
    </div>
  );
}

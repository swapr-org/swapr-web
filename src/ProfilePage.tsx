import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { isComplete, useLoadedProfile } from './profile';
import { isUnauthorized, ServiceError } from './api';
import { useUserService } from './userService';
import CitySearch, { cityUnpicked } from './CitySearch';
import { describedBy } from './describedBy';
import { cityLabel } from './listings';
import { usePageTitle } from './usePageTitle';

const maxNameLength = 50;
const formFields = ['displayName', 'cityId', 'radiusKm'] as const;

type FormField = (typeof formFields)[number];
type FieldErrors = Partial<Record<FormField, string>>;

const nameEmpty = 'Enter your display name.';
const nameTooLong = `Keep your display name to ${maxNameLength} characters or fewer.`;
const cityEmpty = 'Enter your city and pick it from the list.';
const radiusInvalid = 'Pick a search radius from 1 to 100 km.';

const inputIds: Record<FormField, string> = { displayName: 'display-name', cityId: 'city', radiusKm: 'radius' };

function isFormField(field: string): field is FormField {
  return (formFields as readonly string[]).includes(field);
}

function serverFieldError(field: FormField, message: string): string {
  if (field === 'displayName') {
    return /character/i.test(message) ? nameTooLong : nameEmpty;
  }
  return field === 'cityId' ? cityUnpicked : radiusInvalid;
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
  const [radiusKm, setRadiusKm] = useState(profile.radiusKm);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [focusTarget, setFocusTarget] = useState<{ field: FormField } | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const complete = isComplete(profile);

  useEffect(() => {
    if (focusTarget !== null) {
      document.getElementById(inputIds[focusTarget.field])?.focus();
    }
  }, [focusTarget]);

  function clearError(field: FormField) {
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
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
        <CitySearch
          text={cityText}
          picked={city !== null}
          error={fieldErrors.cityId}
          onChange={(text, picked) => {
            setCityText(text);
            setCity(picked);
            clearError('cityId');
          }}
          onError={(message) => setFieldErrors((current) => ({ ...current, cityId: message }))}
        />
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

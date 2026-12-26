import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { isConflict, isUnauthorized, ServiceError } from './api';
import CategoryFilter, { categoryPath } from './CategoryFilter';
import CitySearch, { cityUnpicked } from './CitySearch';
import { describedBy } from './describedBy';
import { cityLabel, conditionLabels, valueBandLabels } from './listings';
import {
  putPhoto,
  useListingService,
  type Condition,
  type ListingInput,
  type OwnListing,
  type ValueBand,
} from './listingService';
import LoadFailed from './LoadFailed';
import PhotoField, { type FormPhoto } from './PhotoField';
import { useLoadedProfile } from './profile';
import { useLoad } from './useLoad';
import { useUserService, type City } from './userService';

const maxTitleLength = 80;
const maxDescriptionLength = 2000;
const formFields = ['photos', 'title', 'description', 'category', 'condition', 'valueBand', 'city'] as const;

type FormField = (typeof formFields)[number];
type FieldErrors = Partial<Record<FormField, string>>;

const photosEmpty = 'Add at least one photo.';
const titleEmpty = 'Enter a title.';
const titleTooLong = `Keep your title to ${maxTitleLength} characters or fewer.`;
const descriptionEmpty = 'Enter a description.';
const descriptionTooLong = `Keep your description to ${maxDescriptionLength} characters or fewer.`;
const categoryUnpicked = 'Choose a category, down to the last level.';
const conditionUnpicked = 'Choose the condition of your item.';
const valueBandUnpicked = 'Choose a value band.';
const cityEmpty = 'Enter a city and pick it from the list.';

function length(text: string): number {
  return [...text.trim()].length;
}

function serverFieldError(field: string, message: string): [FormField, string] | null {
  const tooLong = /character/i.test(message);
  if (field === 'title') {
    return ['title', tooLong ? titleTooLong : titleEmpty];
  }
  if (field === 'description') {
    return ['description', tooLong ? descriptionTooLong : descriptionEmpty];
  }
  if (field === 'categoryId') {
    return ['category', categoryUnpicked];
  }
  if (field === 'condition') {
    return ['condition', conditionUnpicked];
  }
  if (field === 'valueBand') {
    return ['valueBand', valueBandUnpicked];
  }
  return field === 'location' || field.startsWith('location.') ? ['city', cityUnpicked] : null;
}

function focusId(field: FormField): string {
  if (field === 'photos') {
    return 'add-photos';
  }
  return field === 'valueBand' ? 'value-band' : field;
}

interface Props {
  listing?: OwnListing;
  notice?: string;
  reload?: () => void;
}

export default function ListingForm({ listing, notice = '', reload }: Props) {
  const listingService = useListingService();
  const userService = useUserService();
  const { profile } = useLoadedProfile();
  const navigate = useNavigate();
  const taxonomy = useLoad(() => userService.getTaxonomy());
  const [photos, setPhotos] = useState<FormPhoto[]>(
    () => listing?.photos.map(({ id, url }) => ({ key: id, id, url, attached: true })) ?? [],
  );
  const [addingPhotos, setAddingPhotos] = useState(false);
  const [title, setTitle] = useState(listing?.title ?? '');
  const [description, setDescription] = useState(listing?.description ?? '');
  const [categoryId, setCategoryId] = useState<string | null>(listing?.categoryId ?? null);
  const [condition, setCondition] = useState<Condition | ''>(listing?.condition ?? '');
  const [valueBand, setValueBand] = useState<ValueBand | ''>(listing?.valueBand ?? '');
  const [cityText, setCityText] = useState(cityLabel(listing?.city ?? profile.city!));
  const [city, setCity] = useState<City | 'kept' | null>(listing === undefined ? profile.city : 'kept');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [focusTarget, setFocusTarget] = useState<{ field: FormField } | null>(null);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [status, setStatus] = useState(notice);
  const mounted = useRef(true);

  const path = taxonomy.status === 'loaded' ? categoryPath(taxonomy.data, categoryId) : [];

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (focusTarget === null) {
      return;
    }
    const { field } = focusTarget;
    const target =
      field === 'category'
        ? [...document.querySelectorAll<HTMLElement>('select[id^="category-"]')].at(-1)
        : document.getElementById(focusId(field));
    target?.focus();
  }, [focusTarget]);

  function clearError(field: FormField) {
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  }

  function showErrors(errors: FieldErrors) {
    setFieldErrors(errors);
    const first = formFields.find((field) => errors[field] !== undefined);
    if (first !== undefined) {
      setFocusTarget({ field: first });
    }
  }

  function validate(): FieldErrors {
    const errors: FieldErrors = {};
    if (photos.length === 0) {
      errors.photos = photosEmpty;
    }
    if (length(title) === 0) {
      errors.title = titleEmpty;
    } else if (length(title) > maxTitleLength) {
      errors.title = titleTooLong;
    }
    if (length(description) === 0) {
      errors.description = descriptionEmpty;
    } else if (length(description) > maxDescriptionLength) {
      errors.description = descriptionTooLong;
    }
    if (categoryId === null || (taxonomy.status === 'loaded' && !path.at(-1)?.leaf)) {
      errors.category = categoryUnpicked;
    }
    if (condition === '') {
      errors.condition = conditionUnpicked;
    }
    if (valueBand === '') {
      errors.valueBand = valueBandUnpicked;
    }
    if (city === null) {
      errors.city = cityText.trim() === '' ? cityEmpty : cityUnpicked;
    }
    return errors;
  }

  function showSaveError(error: unknown) {
    if (isUnauthorized(error)) {
      return;
    }
    setProgress('');
    if (listing !== undefined && isConflict(error)) {
      setConflict(true);
      return;
    }
    const errors = error instanceof ServiceError ? error.fieldErrors : [];
    const mapped = errors.map(({ field, message }) => serverFieldError(field, message));
    showErrors(Object.fromEntries(mapped.filter((entry) => entry !== null)));
    setSaveFailed(mapped.length === 0 || mapped.includes(null));
  }

  async function upload(id: string, blob: Blob): Promise<string> {
    const target = await listingService.requestUpload(id, blob);
    await putPhoto(target, blob);
    return target.photoId;
  }

  async function uploadPhotos(id: string): Promise<'saved' | 'incomplete' | 'notSaved'> {
    const queue = photos.filter((photo) => photo.id === undefined);
    const uploaded = new Map<string, string>();
    for (const [position, photo] of queue.entries()) {
      setProgress(`Uploading photo ${position + 1} of ${queue.length}`);
      try {
        uploaded.set(photo.key, await upload(id, photo.blob!));
      } catch (error) {
        if (isUnauthorized(error) || (listing !== undefined && isConflict(error))) {
          throw error;
        }
      }
    }
    setProgress('');
    const next = photos.map((photo) => ({ ...photo, id: photo.id ?? uploaded.get(photo.key) }));
    const ids = next.flatMap((photo) => photo.id ?? []);
    let listed = false;
    if (ids.length > 0) {
      try {
        await listingService.setPhotos(id, ids);
        listed = true;
      } catch (error) {
        if (isUnauthorized(error) || (listing !== undefined && isConflict(error))) {
          throw error;
        }
      }
    }
    const result = next.map((photo) => {
      const attached = photo.attached === true || (listed && photo.id !== undefined);
      return { ...photo, attached, failed: !attached };
    });
    setPhotos(result);
    if (!listed) {
      return 'notSaved';
    }
    return result.every((photo) => photo.attached) ? 'saved' : 'incomplete';
  }

  async function save(input: ListingInput) {
    const { id } =
      listing === undefined ? await listingService.create(input) : await listingService.replace(listing.id, input);
    const outcome = await uploadPhotos(id);
    if (!mounted.current) {
      return;
    }
    if (outcome === 'saved') {
      const message = listing === undefined ? 'Your item is listed.' : 'Your changes are saved.';
      navigate('/listings', { state: { message } });
    } else if (listing === undefined) {
      navigate(`/listings/${id}/edit`, { replace: true, state: { photosFailed: true } });
    } else {
      setStatus(
        outcome === 'incomplete'
          ? "Your changes were saved, but some photos weren't added."
          : "Your changes were saved, but your photo changes weren't. Try again.",
      );
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveFailed(false);
    setConflict(false);
    setStatus('');
    const errors = validate();
    showErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    setSaving(true);
    try {
      await save({
        title,
        description,
        categoryId: categoryId!,
        condition: condition as Condition,
        valueBand: valueBand as ValueBand,
        ...(city !== 'kept' && {
          location: {
            latitude: city!.latitude,
            longitude: city!.longitude,
            city: city!.name,
            region: city!.region,
            countryCode: city!.countryCode,
          },
        }),
      });
    } catch (error) {
      showSaveError(error);
    } finally {
      setSaving(false);
    }
  }

  const errorProps = (field: FormField, id: string, hint?: string) => ({
    id,
    'aria-invalid': fieldErrors[field] !== undefined || undefined,
    'aria-describedby': describedBy(hint ?? false, fieldErrors[field] !== undefined && `${id}-error`),
  });

  const errorText = (field: FormField, id: string) =>
    fieldErrors[field] !== undefined && (
      <p id={`${id}-error`} className="error" role="alert">
        {fieldErrors[field]}
      </p>
    );

  const [submitLabel, savingLabel] = listing === undefined ? ['List item', 'Listing…'] : ['Save changes', 'Saving…'];

  return (
    <form className="form" noValidate onSubmit={handleSubmit}>
      <PhotoField
        photos={photos}
        error={fieldErrors.photos}
        disabled={saving}
        onAdding={setAddingPhotos}
        onChange={(change) => {
          setPhotos(change);
          clearError('photos');
        }}
      />
      <div className="field">
        <label htmlFor="title">Title</label>
        <input
          {...errorProps('title', 'title', 'title-hint')}
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            clearError('title');
          }}
        />
        <p id="title-hint" className="hint">
          1 to {maxTitleLength} characters
        </p>
        {errorText('title', 'title')}
      </div>
      <div className="field">
        <label htmlFor="description">Description</label>
        <textarea
          {...errorProps('description', 'description', 'description-hint')}
          rows={5}
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
            clearError('description');
          }}
        />
        <p id="description-hint" className="hint">
          1 to {maxDescriptionLength} characters
        </p>
        {errorText('description', 'description')}
      </div>
      <div className="field">
        {taxonomy.status === 'loading' && <p>Loading categories…</p>}
        {taxonomy.status === 'failed' && <LoadFailed message="Couldn't load categories." retry={taxonomy.retry} />}
        {taxonomy.status === 'loaded' && (
          <CategoryFilter
            roots={taxonomy.data}
            path={path}
            emptyLabel="Choose one"
            errorId={fieldErrors.category === undefined ? undefined : 'category-error'}
            pick={(id) => {
              setCategoryId(id);
              clearError('category');
            }}
          />
        )}
        {errorText('category', 'category')}
      </div>
      <div className="field">
        <label htmlFor="condition">Condition</label>
        <select
          {...errorProps('condition', 'condition')}
          value={condition}
          onChange={(event) => {
            setCondition(event.target.value as Condition);
            clearError('condition');
          }}
        >
          <option value="">Choose one</option>
          {Object.entries(conditionLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        {errorText('condition', 'condition')}
      </div>
      <div className="field">
        <label htmlFor="value-band">Value band</label>
        <select
          {...errorProps('valueBand', 'value-band', 'value-band-hint')}
          value={valueBand}
          onChange={(event) => {
            setValueBand(event.target.value as ValueBand);
            clearError('valueBand');
          }}
        >
          <option value="">Choose one</option>
          {Object.entries(valueBandLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <p id="value-band-hint" className="hint">
          Only you can see this. Other people never see your value band.
        </p>
        {errorText('valueBand', 'value-band')}
      </div>
      <CitySearch
        text={cityText}
        picked={city !== null}
        error={fieldErrors.city}
        hint="Other people see the city, not an exact location."
        onChange={(text, picked) => {
          setCityText(text);
          setCity(picked);
          clearError('city');
        }}
        onError={(message) => setFieldErrors((current) => ({ ...current, city: message }))}
      />
      <p role="status">{progress || status}</p>
      {conflict && (
        <div role="alert">
          <p className="error">This listing changed since you opened it. Reload it and try again.</p>
          <button type="button" className="button button-secondary" onClick={reload}>
            Reload
          </button>
        </div>
      )}
      {saveFailed && (
        <p className="error" role="alert">
          Couldn&apos;t save your listing. Try again.
        </p>
      )}
      <button type="submit" className="button button-primary" disabled={saving || addingPhotos}>
        {saving ? savingLabel : submitLabel}
      </button>
      {listing !== undefined &&
        (saving ? (
          <button type="button" className="button button-secondary" disabled>
            Cancel
          </button>
        ) : (
          <Link to="/listings" className="button button-secondary">
            Cancel
          </Link>
        ))}
    </form>
  );
}

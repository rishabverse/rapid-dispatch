import { useQuery } from '@tanstack/react-query';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { duplicatesOf, type PossibleDuplicate } from '../../api/bookings';
import { listHospitals } from '../../api/catalog';
import { ApiError } from '../../api/client';
import { queryKeys } from '../../api/queryKeys';
import { Dialog } from '../../components/Dialog';
import type { Notice } from '../../components/Notice';
import { AREAS, randomPickup } from '../../lib/hyderabad';
import { PRIORITY_LABEL } from '../../lib/status';
import type { CreateBookingRequest } from '../../types/api';
import { BOOKING_PRIORITIES, type BookingPriority } from '../../types/enums';
import { DuplicateDialog } from './DuplicateDialog';
import { useAssignBooking, useCreateBooking } from './mutations';
import { assignedNotice, errorNotice } from './notices';

interface Form {
  patientName: string;
  phone: string;
  latitude: string;
  longitude: string;
  pickupAddress: string;
  hospitalId: string;
  priority: BookingPriority | '';
  notes: string;
}

const EMPTY: Form = {
  patientName: '',
  phone: '',
  latitude: '',
  longitude: '',
  pickupAddress: '',
  hospitalId: '',
  priority: '',
  notes: '',
};

/** Field-error keys as the API sends them (dotted paths) -> the field that shows them. */
type FieldKey =
  'patientName' | 'phone' | 'pickup' | 'pickupAddress' | 'hospitalId' | 'priority' | 'notes';

function fieldOf(apiKey: string): FieldKey | null {
  const known: FieldKey[] = [
    'patientName',
    'phone',
    'pickupAddress',
    'hospitalId',
    'priority',
    'notes',
  ];
  if (known.includes(apiKey as FieldKey)) return apiKey as FieldKey;
  // pickup, pickup.latitude, pickup.longitude
  return apiKey.startsWith('pickup') ? 'pickup' : null;
}

/**
 * Same rule as the API (backend bookings.schemas.ts): an Indian mobile, 10
 * digits starting 6-9, optional +91 or 0 prefix; spaces and hyphens ignored.
 */
const INDIAN_MOBILE = /^(?:\+91|0)?[6-9]\d{9}$/;
const NOTES_MAX = 500;
const ADDRESS_MAX = 200;

/** Quick checks before sending; the API stays the judge of everything else. */
function checkLocally(form: Form): Partial<Record<FieldKey, string>> {
  const errors: Partial<Record<FieldKey, string>> = {};
  if (!form.patientName.trim()) errors.patientName = 'patientName is required';
  if (!form.phone.trim()) errors.phone = 'phone is required';
  else if (!INDIAN_MOBILE.test(form.phone.replace(/[\s-]/g, ''))) {
    errors.phone = 'phone must be a valid 10-digit Indian mobile number';
  }
  const lat = Number(form.latitude);
  const lng = Number(form.longitude);
  if (form.latitude.trim() === '' || form.longitude.trim() === '') {
    errors.pickup = 'pickup latitude and longitude are required';
  } else if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    errors.pickup = 'pickup latitude and longitude must be numbers';
  }
  if (!form.hospitalId) errors.hospitalId = 'hospitalId is required';
  if (!form.priority) errors.priority = 'priority is required';
  return errors;
}

function toRequest(form: Form, confirmNewIncident: boolean): CreateBookingRequest {
  return {
    patientName: form.patientName.trim(),
    phone: form.phone.trim(),
    pickup: { latitude: Number(form.latitude), longitude: Number(form.longitude) },
    ...(form.pickupAddress.trim() && { pickupAddress: form.pickupAddress.trim() }),
    hospitalId: form.hospitalId,
    priority: form.priority as BookingPriority,
    ...(form.notes.trim() && { notes: form.notes.trim() }),
    ...(confirmNewIncident && { confirmNewIncident: true }),
  };
}

/**
 * POST /bookings as a modal form. Shows the API's field errors under each
 * field, handles 409 POSSIBLE_DUPLICATE with its own dialog, and can assign
 * the nearest ambulance straight after creating.
 */
export function NewBookingDialog({
  onClose,
  onNotice,
}: {
  onClose: () => void;
  onNotice: (notice: Notice) => void;
}) {
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<PossibleDuplicate[] | null>(null);
  const hospitals = useQuery({
    queryKey: queryKeys.hospitals,
    queryFn: ({ signal }) => listHospitals(signal),
    staleTime: Infinity,
  });
  const pickupErrorId = useId();
  const create = useCreateBooking();
  const assign = useAssignBooking();
  const busy = create.isPending || assign.isPending;

  function set<K extends keyof Form>(key: K, value: Form[K], field?: FieldKey) {
    setForm((f) => ({ ...f, [key]: value }));
    if (field && errors[field]) setErrors(({ [field]: _gone, ...rest }) => rest);
  }

  function send(confirmNewIncident: boolean) {
    setFormError(null);
    create.mutate(toRequest(form, confirmNewIncident), {
      onSuccess: (booking) => {
        setDuplicates(null);
        // Always try to assign at once; if nothing is free, auto-dispatch takes over.
        assign.mutate(booking.id, {
          onSuccess: (result) => onNotice(assignedNotice(result)),
          onError: (error) => onNotice(errorNotice(error, booking)),
          onSettled: onClose,
        });
      },
      onError: (error) => {
        const dups = duplicatesOf(error);
        if (dups.length > 0) {
          setDuplicates(dups);
          return;
        }
        setDuplicates(null);
        if (error instanceof ApiError && Object.keys(error.fields).length > 0) {
          const next: Partial<Record<FieldKey, string>> = {};
          const unplaced: string[] = [];
          for (const [key, message] of Object.entries(error.fields)) {
            const field = fieldOf(key);
            if (field) next[field] ??= message;
            else unplaced.push(message);
          }
          setErrors(next);
          setFormError(
            `${error.status} ${error.code}. ${Object.keys(error.fields).length} ${
              Object.keys(error.fields).length === 1 ? 'field needs' : 'fields need'
            } fixing.${unplaced.length ? ` ${unplaced.join(' ')}` : ''}`,
          );
        } else if (error instanceof ApiError && error.code === 'HOSPITAL_NOT_FOUND') {
          setErrors({ hospitalId: error.message });
          setFormError(`${error.status} ${error.code}. Pick another hospital.`);
        } else {
          const notice = errorNotice(error);
          setFormError(`${notice.title}. ${notice.text}`);
        }
      },
    });
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const local = checkLocally(form);
    setErrors(local);
    if (Object.keys(local).length > 0) {
      setFormError(
        `${Object.keys(local).length} ${Object.keys(local).length === 1 ? 'field needs' : 'fields need'} fixing.`,
      );
      return;
    }
    send(false);
  }

  if (duplicates) {
    return (
      <DuplicateDialog
        phone={form.phone.trim()}
        duplicates={duplicates}
        busy={busy}
        onBack={() => setDuplicates(null)}
        onConfirm={() => send(true)}
        onOpen={onClose}
      />
    );
  }

  return (
    <Dialog
      title="New booking"
      description="POST /bookings · use made-up patient data only"
      onClose={onClose}
      busy={busy}
      width={640}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="new-booking" className="btn btn--primary" disabled={busy}>
            {create.isPending ? 'Creating…' : assign.isPending ? 'Assigning…' : 'Create booking'}
          </button>
        </>
      }
    >
      <form id="new-booking" className="form" onSubmit={onSubmit} noValidate>
        {formError && (
          <div className="banner" role="alert">
            <span className="banner__text">{formError}</span>
          </div>
        )}

        <div className="form__row">
          <Field label="Patient name" error={errors.patientName}>
            {(a11y) => (
              <input
                {...a11y}
                value={form.patientName}
                onChange={(e) => set('patientName', e.target.value, 'patientName')}
                maxLength={100}
                autoComplete="off"
              />
            )}
          </Field>
          <Field
            label="Phone"
            error={errors.phone}
            help="10-digit mobile starting with 6, 7, 8 or 9. +91 or 0 in front, spaces and hyphens are fine."
          >
            {(a11y) => (
              <input
                {...a11y}
                type="tel"
                value={form.phone}
                onChange={(e) => set('phone', e.target.value, 'phone')}
                placeholder="+91 98480 22211"
                autoComplete="off"
              />
            )}
          </Field>
        </div>

        <fieldset className="form__group">
          <legend className="field__label">Pickup location</legend>
          <div className="form__row">
            <label className="field">
              <span className="field__sub">Area shortcut (fills lat/long)</span>
              <select
                value=""
                onChange={(e) => {
                  const area = AREAS.find((a) => a.name === e.target.value);
                  if (!area) return;
                  set('latitude', String(area.latitude));
                  set('longitude', String(area.longitude), 'pickup');
                }}
              >
                <option value="">Choose an area…</option>
                {AREAS.map((a) => (
                  <option key={a.name} value={a.name}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn btn--dashed"
              onClick={() => {
                const p = randomPickup();
                set('latitude', String(p.latitude));
                set('longitude', String(p.longitude), 'pickup');
              }}
            >
              Random Hyderabad location
            </button>
          </div>
          <div className="form__row">
            <label className="field">
              <span className="field__sub">Latitude</span>
              <input
                className="mono-input"
                inputMode="decimal"
                value={form.latitude}
                onChange={(e) => set('latitude', e.target.value, 'pickup')}
                aria-invalid={Boolean(errors.pickup)}
                aria-describedby={errors.pickup ? pickupErrorId : undefined}
                placeholder="17.4401"
              />
            </label>
            <label className="field">
              <span className="field__sub">Longitude</span>
              <input
                className="mono-input"
                inputMode="decimal"
                value={form.longitude}
                onChange={(e) => set('longitude', e.target.value, 'pickup')}
                aria-invalid={Boolean(errors.pickup)}
                aria-describedby={errors.pickup ? pickupErrorId : undefined}
                placeholder="78.3489"
              />
            </label>
          </div>
          {errors.pickup && (
            <span id={pickupErrorId} className="field__error">
              {errors.pickup}
            </span>
          )}
        </fieldset>

        <Field
          label="Pickup address or landmark"
          hint="optional"
          error={errors.pickupAddress}
          help={`Shown on the board next to the area · ${form.pickupAddress.length} / ${ADDRESS_MAX}`}
        >
          {(a11y) => (
            <input
              {...a11y}
              value={form.pickupAddress}
              maxLength={ADDRESS_MAX}
              onChange={(e) => set('pickupAddress', e.target.value, 'pickupAddress')}
              placeholder="Opp. JNTU gate 2, 3rd floor"
              autoComplete="off"
            />
          )}
        </Field>

        <Field label="Destination hospital" error={errors.hospitalId}>
          {(a11y) => (
            <select
              {...a11y}
              value={form.hospitalId}
              onChange={(e) => set('hospitalId', e.target.value, 'hospitalId')}
              disabled={!hospitals.data}
            >
              <option value="">
                {hospitals.isError
                  ? 'Could not load hospitals'
                  : hospitals.data
                    ? 'Choose a hospital…'
                    : 'Loading hospitals…'}
              </option>
              {hospitals.data?.data.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                  {h.area ? `, ${h.area}` : ''}
                </option>
              ))}
            </select>
          )}
        </Field>

        <fieldset className="form__group">
          <legend className="field__label">Priority</legend>
          <div className="prio">
            {BOOKING_PRIORITIES.map((p) => (
              <label
                key={p}
                className={`prio__opt prio__opt--${p}${form.priority === p ? ' prio__opt--on' : ''}`}
              >
                <input
                  type="radio"
                  name="priority"
                  checked={form.priority === p}
                  onChange={() => set('priority', p, 'priority')}
                />
                {PRIORITY_LABEL[p]}
                {p === 'critical' && <span className="prio__tag">ALS</span>}
              </label>
            ))}
          </div>
          {errors.priority ? (
            <span className="field__error">{errors.priority}</span>
          ) : (
            <p className="field__help">
              Critical gets the nearest free ALS ambulance, others the nearest BLS. If none of that
              type is free, the nearest of the other type goes.
            </p>
          )}
        </fieldset>

        <Field
          label="Notes"
          hint="optional"
          error={errors.notes}
          help={`Up to ${NOTES_MAX} characters · ${form.notes.length} / ${NOTES_MAX}`}
        >
          {(a11y) => (
            <textarea
              {...a11y}
              rows={2}
              value={form.notes}
              maxLength={NOTES_MAX}
              onChange={(e) => set('notes', e.target.value, 'notes')}
              placeholder="Condition, landmark, gate number…"
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

interface FieldA11y {
  id: string;
  'aria-invalid': boolean;
  'aria-describedby': string | undefined;
}

/**
 * Label + control + help or error. Both sit outside the label and are linked
 * with aria-describedby, so the control's accessible name stays the label.
 * An error replaces the help line (the error message states the rule too).
 */
function Field({
  label,
  hint,
  help,
  error,
  children,
}: {
  label: string;
  hint?: string;
  /** The field's constraints, shown under it while there is no error. */
  help?: string;
  error?: string;
  children: (a11y: FieldA11y) => ReactNode;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const helpId = `${id}-help`;
  const describedBy = error ? errorId : help ? helpId : undefined;
  return (
    <div className={`field${error ? ' field--error' : ''}`}>
      <label htmlFor={id} className="field__label">
        {label} {hint && <span className="field__hint">({hint})</span>}
      </label>
      {children({
        id,
        'aria-invalid': Boolean(error),
        'aria-describedby': describedBy,
      })}
      {error ? (
        <span id={errorId} className="field__error">
          {error}
        </span>
      ) : (
        help && (
          <p id={helpId} className="field__help">
            {help}
          </p>
        )
      )}
    </div>
  );
}

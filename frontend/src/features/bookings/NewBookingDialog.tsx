import { useQuery } from '@tanstack/react-query';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { duplicatesOf, type PossibleDuplicate } from '../../api/bookings';
import { listHospitals } from '../../api/catalog';
import { ApiError } from '../../api/client';
import { queryKeys } from '../../api/queryKeys';
import { Dialog } from '../../components/Dialog';
import type { Notice } from '../../components/Notice';
import { formatPhone } from '../../lib/format';
import { AREAS } from '../../lib/hyderabad';
import { PRIORITY_LABEL } from '../../lib/status';
import type { CreateBookingRequest } from '../../types/api';
import { BOOKING_PRIORITIES, type BookingPriority } from '../../types/enums';
import { DuplicateDialog } from './DuplicateDialog';
import { useAssignBooking, useCreateBooking } from './mutations';
import { assignedNotice, errorNotice } from './notices';

interface Form {
  patientName: string;
  /** 10 digits; +91 is fixed in the UI. */
  phone: string;
  /** A name from AREAS; its centre becomes the pickup coordinates. */
  area: string;
  pickupAddress: string;
  hospitalId: string;
  priority: BookingPriority | '';
  notes: string;
}

const EMPTY: Form = {
  patientName: '',
  phone: '',
  area: '',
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
 * The 10 digits after +91, same rule as the API (backend bookings.schemas.ts):
 * an Indian mobile starts with 6, 7, 8 or 9.
 */
const MOBILE_DIGITS = /^[6-9]\d{9}$/;

/**
 * The 10-digit number out of anything pasted: "+91 98480-22211",
 * "09848022211" or "98480 22211" all give "9848022211".
 */
function mobileDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits.slice(0, 10);
}
const NOTES_MAX = 500;
const ADDRESS_MAX = 200;

/** Quick checks before sending; the API stays the judge of everything else. */
function checkLocally(form: Form): Partial<Record<FieldKey, string>> {
  const errors: Partial<Record<FieldKey, string>> = {};
  if (!form.patientName.trim()) errors.patientName = 'patientName is required';
  if (!form.phone) errors.phone = 'phone is required';
  else if (!MOBILE_DIGITS.test(form.phone)) {
    errors.phone = 'phone must be a valid 10-digit Indian mobile number';
  }
  if (!AREAS.some((a) => a.name === form.area)) errors.pickup = 'Choose a pickup area';
  if (!form.hospitalId) errors.hospitalId = 'hospitalId is required';
  if (!form.priority) errors.priority = 'priority is required';
  return errors;
}

/** The chosen area's centre (checkLocally has made sure it exists). */
function pickupOf(areaName: string): CreateBookingRequest['pickup'] {
  const area = AREAS.find((a) => a.name === areaName)!;
  return { latitude: area.latitude, longitude: area.longitude };
}

function toRequest(form: Form, confirmNewIncident: boolean): CreateBookingRequest {
  return {
    patientName: form.patientName.trim(),
    phone: `+91${form.phone}`,
    pickup: pickupOf(form.area),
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
        phone={formatPhone(`+91${form.phone}`)}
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
            help="10-digit mobile number starting with 6, 7, 8 or 9"
          >
            {(a11y) => (
              <div className="phone">
                <span className="phone__prefix" aria-hidden="true">
                  +91
                </span>
                <input
                  {...a11y}
                  type="tel"
                  inputMode="numeric"
                  value={form.phone}
                  onChange={(e) =>
                    set('phone', e.target.value.replace(/\D/g, '').slice(0, 10), 'phone')
                  }
                  onPaste={(e) => {
                    e.preventDefault();
                    set('phone', mobileDigits(e.clipboardData.getData('text')), 'phone');
                  }}
                  placeholder="98480 22211"
                  autoComplete="off"
                />
              </div>
            )}
          </Field>
        </div>

        <Field label="Pickup area" error={errors.pickup}>
          {(a11y) => (
            <select
              {...a11y}
              value={form.area}
              onChange={(e) => set('area', e.target.value, 'pickup')}
            >
              <option value="">Choose an area…</option>
              {AREAS.map((a) => (
                <option key={a.name} value={a.name}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
        </Field>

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

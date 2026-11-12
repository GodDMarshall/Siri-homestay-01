'use client';

import Link from 'next/link';
import { useActionState, useState, type FormEvent, type ReactNode } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { NumberStepper } from '@/components/ui/number-stepper';
import { SubmitButton } from '@/components/ui/submit-button';
import type { CalendarDate } from '@/lib/dates';
import {
  ENQUIRY_FIELDS,
  FIELD_IDS,
  FIELD_LABELS,
  FORM_LIMITS,
  FORM_TOKEN_FIELD,
  HONEYPOT_FIELD,
  MESSAGE_MAX_LENGTH,
  NAME_MAX_LENGTH,
  PHONE_MAX_LENGTH,
  ROOM_FIELD,
  VILLA_COUNT,
  type EnquiryField,
} from '@/lib/enquiry/constants';
import type { EnquiryFormState } from '@/lib/enquiry/form-state';
import type { EnquiryFieldErrors } from '@/lib/enquiry/values';
import { FormSummary } from './form-summary';
import { StayDates } from './stay-dates';
import styles from './booking.module.css';

export interface EnquiryFormProps {
  /** The Server Action that receives the form. */
  action: (state: EnquiryFormState, formData: FormData) => Promise<EnquiryFormState>;
  initialState: EnquiryFormState;
  /** Today at the property, for the bounds of the date inputs. */
  today: CalendarDate;
  /** The consent wording from the content, and the phrase in it that links to the privacy notice. */
  consentText: string;
  /** What the content says about the villas, shown under that field. */
  villasHint: string;
  /** The line under the button, from the content. */
  paymentNote: string;
  /** Title of the room journey the visitor came from, in words. */
  roomTitle: string | null;
  /** Rendered above the fields when the visitor came from a room journey. */
  roomNote?: ReactNode;
}

const PRIVACY_PHRASE = 'privacy notice';

/** The consent sentence with its last "privacy notice" turned into a link to that page. */
function ConsentLabel({ text }: { text: string }) {
  const at = text.lastIndexOf(PRIVACY_PHRASE);
  const link = (
    // A new tab, so that reading the notice does not cost the visitor what they have typed.
    <Link href="/privacy" target="_blank" rel="noopener">
      {PRIVACY_PHRASE}
      <span className="sr-only"> (opens in a new tab)</span>
    </Link>
  );
  if (at < 0) {
    return (
      <>
        {text} Read the {link}.
      </>
    );
  }
  return (
    <>
      {text.slice(0, at)}
      {link}
      {text.slice(at + PRIVACY_PHRASE.length)}
    </>
  );
}

/** A count as the stepper wants it: a whole number, or the fallback when the text is not one. */
function countOf(text: string, fallback: number): number {
  return /^\d{1,6}$/.test(text.trim()) ? Number(text.trim()) : fallback;
}

// A message under one of these may be cured by changing its partner: the stay is
// the two dates together, and the size of the group is adults and children together.
const CORRECTED_TOGETHER: Partial<Record<EnquiryField, readonly EnquiryField[]>> = {
  checkIn: ['checkIn', 'checkOut'],
  checkOut: ['checkIn', 'checkOut'],
  adults: ['adults', 'children'],
  children: ['adults', 'children'],
};

function isEnquiryField(name: string): name is EnquiryField {
  return (ENQUIRY_FIELDS as readonly string[]).includes(name);
}

interface FieldsProps extends Pick<
  EnquiryFormProps,
  'today' | 'consentText' | 'villasHint' | 'paymentNote'
> {
  state: EnquiryFormState;
}

/**
 * The controls. Mounted afresh for every answer of the server, so they start
 * from the values that came back, which are the values the visitor sent.
 */
function Fields({ state, today, consentText, villasHint, paymentNote }: FieldsProps) {
  const { values } = state;
  const adults = countOf(values.adults, 1);
  const children = countOf(values.children, 0);
  const villas = countOf(values.villas, 1);
  // The server's message about a field stands until the visitor changes that
  // field: a red line under an answer that has just been corrected would mislead.
  const [corrected, setCorrected] = useState<readonly EnquiryField[]>([]);
  const fieldErrors: EnquiryFieldErrors = {};
  for (const field of ENQUIRY_FIELDS) {
    if (!corrected.includes(field)) fieldErrors[field] = state.fieldErrors[field];
  }

  function markCorrected(field: EnquiryField) {
    const fields = CORRECTED_TOGETHER[field] ?? [field];
    setCorrected((current) =>
      fields.every((name) => current.includes(name)) ? current : [...current, ...fields],
    );
  }

  function handleChange(event: FormEvent<HTMLDivElement>) {
    const { target } = event;
    if (
      (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
      isEnquiryField(target.name)
    ) {
      markCorrected(target.name);
    }
  }

  return (
    <div className={styles.fields} onChange={handleChange}>
      <input type="hidden" name={ROOM_FIELD} value={values.room} />
      <input type="hidden" name={FORM_TOKEN_FIELD} value={state.formToken} />
      <div className={styles.trap} aria-hidden="true">
        <label htmlFor="enquiry-details-check">Leave this field empty</label>
        <input
          id="enquiry-details-check"
          name={HONEYPOT_FIELD}
          type="text"
          tabIndex={-1}
          autoComplete="off"
          defaultValue=""
        />
      </div>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>How we reach you</legend>
        <Field
          label={FIELD_LABELS.fullName}
          id={FIELD_IDS.fullName}
          error={fieldErrors.fullName}
          required
        >
          <Input
            name="fullName"
            autoComplete="name"
            autoCapitalize="words"
            spellCheck={false}

            maxLength={NAME_MAX_LENGTH}
            defaultValue={values.fullName}
          />
        </Field>
        <Field
          label={FIELD_LABELS.phone}
          id={FIELD_IDS.phone}
          hint="We call or message you on this number. Add the country code if it is not an Indian number."
          error={fieldErrors.phone}
          required
        >
          <Input
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"

            maxLength={PHONE_MAX_LENGTH}
            defaultValue={values.phone}
          />
        </Field>
        <Field
          label={FIELD_LABELS.email}
          id={FIELD_IDS.email}
          hint="If you give one, we can also reply by email."
          error={fieldErrors.email}
          optional
        >
          <Input
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}

            defaultValue={values.email}
          />
        </Field>
      </fieldset>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>Your stay</legend>
        <StayDates
          today={today}
          defaultCheckIn={values.checkIn}
          defaultCheckOut={values.checkOut}
          checkInError={fieldErrors.checkIn}
          checkOutError={fieldErrors.checkOut}
        />
      </fieldset>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>Your group</legend>
        <div className={styles.pair}>
          <Field
            label={FIELD_LABELS.adults}
            id={FIELD_IDS.adults}
            error={fieldErrors.adults}
            required
          >
            <NumberStepper
              name="adults"
              itemLabel="adults"
              min={1}
              max={FORM_LIMITS.maxGuestsPerEnquiry}
              defaultValue={adults}
              onValueChange={(value) => value !== adults && markCorrected('adults')}
            />
          </Field>
          <Field label={FIELD_LABELS.children} id={FIELD_IDS.children} error={fieldErrors.children}>
            <NumberStepper
              name="children"
              itemLabel="children"
              min={0}
              max={FORM_LIMITS.maxGuestsPerEnquiry}
              defaultValue={children}
              onValueChange={(value) => value !== children && markCorrected('children')}
            />
          </Field>
        </div>
        <Field
          label={FIELD_LABELS.villas}
          id={FIELD_IDS.villas}
          hint={villasHint}
          error={fieldErrors.villas}
          required
        >
          <NumberStepper
            name="villas"
            itemLabel="villas"
            min={1}
            max={VILLA_COUNT}
            defaultValue={villas}
            onValueChange={(value) => value !== villas && markCorrected('villas')}
          />
        </Field>
      </fieldset>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>Your message</legend>
        <Field
          label={FIELD_LABELS.message}
          id={FIELD_IDS.message}
          hint="Ask us anything here: the tariff for your dates, check-in and check-out times, bed arrangements."
          error={fieldErrors.message}
          optional
        >
          <Textarea name="message" maxLength={MESSAGE_MAX_LENGTH} defaultValue={values.message} />
        </Field>
      </fieldset>

      <div className={styles.send}>
        <Checkbox
          id={FIELD_IDS.consent}
          name="consent"
          value="yes"
          required
          defaultChecked={values.consent}
          label={<ConsentLabel text={consentText} />}
          error={fieldErrors.consent}
        />
        <SubmitButton size="lg" loadingLabel="Sending your enquiry">
          Send enquiry
        </SubmitButton>
        <p className={styles.sendNote}>
          This sends an enquiry, not a booking. We confirm availability and the tariff when we
          reply. {paymentNote}
        </p>
      </div>
    </div>
  );
}

/**
 * The enquiry form. Every control is an ordinary form control that posts with
 * the form, so the same markup works as a plain POST without JavaScript: the
 * server then renders this component again with the state its action returned.
 */
export function EnquiryForm({
  action,
  initialState,
  today,
  consentText,
  villasHint,
  paymentNote,
  roomTitle,
  roomNote,
}: EnquiryFormProps) {
  const [state, formAction] = useActionState(action, initialState);

  return (
    <form action={formAction} noValidate className={styles.form} aria-label="Enquiry">
      <FormSummary state={state} roomTitle={roomTitle} />
      {roomNote}
      <Fields
        key={state.attempt}
        state={state}
        today={today}
        consentText={consentText}
        villasHint={villasHint}
        paymentNote={paymentNote}
      />
    </form>
  );
}

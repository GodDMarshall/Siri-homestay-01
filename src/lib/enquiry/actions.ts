'use server';

import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { todayInTimeZone } from '@/lib/dates';
import { dispatchPendingNotifications } from '@/lib/notify/dispatch';
import { requestContext } from '@/lib/security/request';
import { ENQUIRY_SENT_PATH } from './constants';
import { minutesFromSeconds, type EnquiryFormState } from './form-state';
import { parseEnquiryForm, readEnquiryForm } from './schema';
import { tokenForRedisplay } from './spam-guard';
import { submitEnquiry } from './submit';

// The enquiry form's Server Action: the only way the public site writes to the
// database. It reads the request, hands the work to `submitEnquiry`, and turns
// the outcome into either a redirect to the confirmation page or a state for
// the form to show. Expected failures are return values; nothing here throws
// for something a visitor did.

function nextAttempt(previous: EnquiryFormState | undefined): number {
  // The previous state comes back from the browser: trust nothing but a small number.
  const attempt = previous?.attempt;
  return typeof attempt === 'number' && Number.isInteger(attempt) && attempt >= 0 && attempt < 1e6
    ? attempt + 1
    : 1;
}

function tokenToShowAgain(current: string): string {
  try {
    return tokenForRedisplay(current);
  } catch {
    // SESSION_SECRET is missing in production; the form cannot be accepted until it is set.
    return current;
  }
}

function sentUrl(reference: string): string {
  return `${ENQUIRY_SENT_PATH}?ref=${encodeURIComponent(reference)}`;
}

export async function sendEnquiry(
  previous: EnquiryFormState,
  formData: FormData,
): Promise<EnquiryFormState> {
  const raw = readEnquiryForm(formData);
  const answer: EnquiryFormState = {
    status: 'invalid',
    attempt: nextAttempt(previous),
    fieldErrors: {},
    formErrors: [],
    values: raw.values,
    formToken: raw.formToken,
    limit: null,
  };

  const parsed = parseEnquiryForm(raw.values, { today: todayInTimeZone() });
  if (!parsed.success) {
    return {
      ...answer,
      fieldErrors: parsed.fieldErrors,
      formToken: tokenToShowAgain(raw.formToken),
    };
  }

  const outcome = await submitEnquiry(
    { ...parsed.data, honeypot: raw.honeypot, formToken: raw.formToken },
    await requestContext(),
  );

  switch (outcome.status) {
    case 'sent':
      // The emails go out once the response has left: the guest never waits for a mail server.
      after(() => dispatchPendingNotifications());
      redirect(sentUrl(outcome.reference));
    case 'discarded':
      // A robot sees the same answer as a guest. Nothing was saved, so nothing is sent.
      redirect(sentUrl(outcome.reference));
    case 'invalid':
      return {
        ...answer,
        fieldErrors: outcome.fieldErrors,
        formErrors: outcome.formErrors,
        formToken: tokenToShowAgain(raw.formToken),
      };
    case 'ask_again':
      return { ...answer, status: 'ask_again', formToken: tokenToShowAgain(raw.formToken) };
    case 'limited':
      return {
        ...answer,
        status: 'limited',
        formToken: tokenToShowAgain(raw.formToken),
        limit: { scope: outcome.scope, minutes: minutesFromSeconds(outcome.retryAfterSeconds) },
      };
    case 'unavailable':
      return { ...answer, status: 'unavailable', formToken: tokenToShowAgain(raw.formToken) };
  }
}

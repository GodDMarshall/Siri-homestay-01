'use client';

import { Mail } from 'lucide-react';
import { useEffect, useRef, type MouseEvent } from 'react';
import { EmailLink } from '@/components/site/email-link';
import { ButtonLink } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { site } from '@/content/site';
import { FIELD_IDS } from '@/lib/enquiry/constants';
import {
  describeWait,
  enquiryMailtoHref,
  fieldsWithErrors,
  type EnquiryFormState,
} from '@/lib/enquiry/form-state';
import { PhoneLinks } from './contact-links';
import styles from './booking.module.css';

export interface FormSummaryProps {
  state: EnquiryFormState;
  /** Title of the room journey the visitor came from, for the email draft. */
  roomTitle: string | null;
}

function jumpToField(event: MouseEvent<HTMLAnchorElement>, id: string) {
  const control = document.getElementById(id);
  if (!control) return;
  event.preventDefault();
  control.focus({ preventScroll: true });
  // Bring the label into view with the control, not the control alone.
  (control.closest('.ui-field, .ui-check-group') ?? control).scrollIntoView({ block: 'center' });
}

/**
 * What the server said about a form that was not saved, at the top of the form.
 * It takes focus when it appears, so a keyboard or screen-reader user lands on
 * the explanation and not on an unchanged page. Without JavaScript the browser
 * does the same through the autofocus attribute.
 */
export function FormSummary({ state, roomTitle }: FormSummaryProps) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state.status !== 'idle') box.current?.focus();
  }, [state.status, state.attempt]);

  if (state.status === 'idle') return null;

  const fields = fieldsWithErrors(state.fieldErrors);

  return (
    <div
      ref={box}
      role="alert"
      tabIndex={-1}
      // The attribute matters on a page the server re-rendered for a browser without JavaScript.
      autoFocus
      data-testid="enquiry-summary"
      data-status={state.status}
    >
      {state.status === 'invalid' ? (
        <Notice
          tone="error"
          title={
            fields.length === 0
              ? 'Your enquiry could not be sent'
              : fields.length === 1
                ? 'One answer needs your attention'
                : `${fields.length} answers need your attention`
          }
        >
          <p>Your enquiry has not been sent yet.</p>
          {fields.length > 0 ? (
            <ul className={styles.summaryList}>
              {fields.map((field) => (
                <li key={field}>
                  <a
                    href={`#${FIELD_IDS[field]}`}
                    onClick={(event) => jumpToField(event, FIELD_IDS[field])}
                  >
                    {state.fieldErrors[field]}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          {state.formErrors.map((message) => (
            <p key={message}>{message}</p>
          ))}
          {state.formErrors.length > 0 ? <PhoneLinks /> : null}
        </Notice>
      ) : null}

      {state.status === 'ask_again' ? (
        <Notice tone="warning" title="Please send your enquiry once more">
          <p>
            This page had been open for a long while, so we could not accept the form the first
            time. Nothing you typed has been lost: check your details and press Send enquiry again.
          </p>
        </Notice>
      ) : null}

      {state.status === 'limited' ? (
        <Notice tone="warning" title="We cannot take another enquiry just now">
          <p>
            {state.limit?.scope === 'site'
              ? 'More enquiries are arriving than this form can take at the moment.'
              : 'Several enquiries have reached us from your connection in the last hour.'}{' '}
            Your enquiry has not been sent. Please try again in{' '}
            {describeWait(state.limit?.minutes ?? 60)}, or call us now. Nothing you typed has been
            lost.
          </p>
          <PhoneLinks />
        </Notice>
      ) : null}

      {state.status === 'unavailable' ? (
        <Notice tone="error" title="Your enquiry has not been saved">
          <p>
            Our system did not answer, so this enquiry has not reached us. Everything you typed is
            still in the form below.
          </p>
          <p>
            Please try again in a few minutes, or call us. You can also email us the same details:
            the button opens your email program with them already written.
          </p>
          <PhoneLinks />
          <p className={styles.summaryActions}>
            <ButtonLink
              href={enquiryMailtoHref(state.values, roomTitle)}
              variant="secondary"
              size="sm"
              data-testid="enquiry-mailto"
            >
              <Mail aria-hidden="true" />
              Email these details to us
            </ButtonLink>
          </p>
          <p>
            The email goes to <EmailLink email={site.contact.email} />.
          </p>
        </Notice>
      ) : null}
    </div>
  );
}

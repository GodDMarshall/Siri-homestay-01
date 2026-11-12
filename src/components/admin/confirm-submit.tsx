'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useState, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import { Button, type ButtonSize, type ButtonVariant } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Notice } from '@/components/ui/notice';
import { SubmitButton } from '@/components/ui/submit-button';
import { useActionForm } from './action-form';

/** Must match CONFIRM_FIELD in src/lib/admin/action.ts (a server-only module). */
const CONFIRM_FIELD = 'confirmed';

const subscribeToNothing = () => () => {};

export interface ConfirmSubmitProps {
  /** The button's label: what the action does, as a verb. "Cancel booking". */
  children: ReactNode;
  /** The question asked before anything happens. "Cancel this booking?" */
  title: string;
  /** What will happen, and whether it can be undone. One or two sentences. */
  description: ReactNode;
  /** The yes. Say the action again: "Yes, cancel the booking". */
  confirmLabel: string;
  /** The no. "No, keep it". */
  cancelLabel?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /**
   * Render the button without the design system's button skin, styled by
   * `className` alone. For places with a look of their own, such as the frame.
   */
  plain?: boolean;
  className?: string;
}

/**
 * The submit button of a form whose action is hard to undo. Use it as the only
 * submit button of an `ActionForm` whose action was made with `{ confirm: true }`.
 *
 * With JavaScript, pressing it opens a dialog that says what will happen; the
 * form is posted only from the dialog's yes. Without JavaScript the first press
 * posts the form, the action answers "this needs a yes" without changing
 * anything, and the page comes back with the same question and the two answers
 * in place of the button. Either way nothing happens on a single press.
 */
export function ConfirmSubmit({
  children,
  title,
  description,
  confirmLabel,
  cancelLabel = 'No, go back',
  variant = 'secondary',
  size,
  plain = false,
  className,
}: ConfirmSubmitProps) {
  const { state, pending } = useActionForm();
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const [open, setOpen] = useState(false);
  const enhanced = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );

  // The page came back from a press made without JavaScript: ask here, in the page.
  if (state.needsConfirmation && !open) {
    return (
      <Notice tone="warning" title={title}>
        <p>{description}</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <SubmitButton variant="primary" size="sm" name={CONFIRM_FIELD} value="yes">
            {confirmLabel}
          </SubmitButton>
          {/* A plain link on purpose: it reloads the page as it was, with or without JavaScript. */}
          <a
            className="link inline-flex min-h-11 items-center"
            href={query ? `${pathname}?${query}` : pathname}
          >
            {cancelLabel}
          </a>
        </div>
      </Notice>
    );
  }

  // Before the page is interactive this is an ordinary submit button, and the action asks for the yes.
  const trigger = {
    type: 'submit' as const,
    className,
    'aria-haspopup': enhanced ? ('dialog' as const) : undefined,
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      setOpen(true);
    },
  };

  return (
    <>
      {plain ? (
        <button {...trigger} disabled={pending} aria-busy={pending || undefined}>
          {children}
        </button>
      ) : (
        <Button {...trigger} variant={variant} size={size} loading={pending}>
          {children}
        </Button>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        dismissOnBackdrop={false}
        footer={
          <>
            <Button variant="quiet" onClick={() => setOpen(false)}>
              {cancelLabel}
            </Button>
            {/* Inside the form, so pressing it posts the form with the yes attached. */}
            <Button type="submit" name={CONFIRM_FIELD} value="yes" onClick={() => setOpen(false)}>
              {confirmLabel}
            </Button>
          </>
        }
      >
        <p>{description}</p>
      </Dialog>
    </>
  );
}

'use client';

import clsx from 'clsx';
import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button, type ButtonSize, type ButtonVariant } from './button';

export interface DialogProps {
  /** Whether the dialog is showing. The parent owns this. */
  open: boolean;
  /** Called when the dialog closes for any reason (Escape, the close button, the backdrop). Set `open` to false here. */
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  /** Actions, right-aligned under the content: usually a quiet "Cancel" and one primary button. */
  footer?: ReactNode;
  size?: 'md' | 'wide';
  /** Clicking outside the panel closes it. Turn off for forms that could lose typed text. */
  dismissOnBackdrop?: boolean;
  className?: string;
  children?: ReactNode;
}

/**
 * A modal built on the native <dialog>: the browser traps focus inside it, makes
 * the rest of the page inert, closes it on Escape and returns focus to whatever
 * opened it.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  footer,
  size = 'md',
  dismissOnBackdrop = true,
  className,
  children,
}: DialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      openerRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  function handleClose() {
    // Browsers restore focus themselves; this covers the ones that do not.
    const opener = openerRef.current;
    openerRef.current = null;
    if (opener?.isConnected && document.activeElement !== opener) {
      opener.focus();
    }
    onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      className={clsx('ui-dialog', size === 'wide' && 'ui-dialog--wide', className)}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClose={handleClose}
      onClick={(event) => {
        // A click on the backdrop lands on the dialog element itself.
        if (dismissOnBackdrop && event.target === event.currentTarget) {
          event.currentTarget.close();
        }
      }}
    >
      <div className="ui-dialog__header">
        <h2 className="ui-dialog__title" id={titleId}>
          {title}
        </h2>
        <button
          type="button"
          className="ui-dialog__close"
          aria-label="Close"
          onClick={() => dialogRef.current?.close()}
        >
          <X aria-hidden="true" />
        </button>
      </div>
      {description ? (
        <p className="ui-dialog__description" id={descriptionId}>
          {description}
        </p>
      ) : null}
      <div className="ui-dialog__body">{children}</div>
      {footer ? <div className="ui-dialog__footer">{footer}</div> : null}
    </dialog>
  );
}

export interface DialogDisclosureProps extends Omit<DialogProps, 'open' | 'onClose'> {
  /** Label of the button that opens the dialog. */
  trigger: ReactNode;
  triggerVariant?: ButtonVariant;
  triggerSize?: ButtonSize;
}

/**
 * A button and the dialog it opens, with the open state kept inside. For server-rendered
 * pages that need a dialog without writing a client component. The button needs JavaScript,
 * so nothing essential may live only inside the dialog.
 */
export function DialogDisclosure({
  trigger,
  triggerVariant = 'secondary',
  triggerSize,
  ...dialog
}: DialogDisclosureProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant={triggerVariant}
        size={triggerSize}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {trigger}
      </Button>
      <Dialog {...dialog} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

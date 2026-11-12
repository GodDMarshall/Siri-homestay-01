import clsx from 'clsx';
import { CircleAlert } from 'lucide-react';
import { useId, type ComponentProps, type ReactNode } from 'react';

export interface CheckboxProps extends Omit<ComponentProps<'input'>, 'type' | 'children'> {
  /** The text beside the box. Clicking anywhere on the row toggles the box. */
  label: ReactNode;
  hint?: ReactNode;
  /** A message that says what is wrong. Its presence marks the box invalid. */
  error?: ReactNode;
}

/** A checkbox with its label, hint and error already connected. */
export function Checkbox({ label, hint, error, id, className, ...rest }: CheckboxProps) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const hasError = error !== undefined && error !== null && error !== false && error !== '';
  const describedBy = clsx(hint ? hintId : false, hasError && errorId) || undefined;

  return (
    <div className={clsx('ui-check-group', className)}>
      <label className="ui-check">
        <input
          {...rest}
          id={controlId}
          type="checkbox"
          className="ui-check__box"
          aria-describedby={describedBy}
          aria-invalid={hasError ? true : undefined}
        />
        <span className="ui-check__text">{label}</span>
      </label>
      <div className="ui-check__extra" aria-live="polite">
        {hint ? (
          <p className="ui-field__hint" id={hintId}>
            {hint}
          </p>
        ) : null}
        {hasError ? (
          <p className="ui-field__error" id={errorId}>
            <CircleAlert aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}

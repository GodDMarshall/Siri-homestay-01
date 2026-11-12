import clsx from 'clsx';
import { CircleAlert } from 'lucide-react';
import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react';

/** What Field hands to the control so that label, hint and error are tied to it. */
export interface FieldControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
  required?: boolean;
}

export interface FieldProps {
  label: ReactNode;
  /** Help shown under the label, before the control. */
  hint?: ReactNode;
  /** A message that says what is wrong and how to put it right. Its presence marks the control invalid. */
  error?: ReactNode;
  required?: boolean;
  /** Adds "(optional)" after the label. Mark the fewer of the two kinds in a form. */
  optional?: boolean;
  /** Use a fixed id instead of a generated one, e.g. to link to the field from an error summary. */
  id?: string;
  className?: string;
  /**
   * The control. Either one element (Input, Textarea, Select, DateField, NumberStepper),
   * which receives the wiring automatically, or a function that is given the wiring
   * and spreads it on the control itself:
   *
   *   <Field label="Name"><Input name="name" /></Field>
   *   <Field label="Name">{(control) => <Input {...control} name="name" />}</Field>
   */
  children: ReactElement<Partial<FieldControlProps>> | ((control: FieldControlProps) => ReactNode);
}

/**
 * Label, hint and error message around one form control, with the ids and
 * aria attributes that connect them. The error is rendered inside a live region
 * that exists from the start, so a message that arrives after a submission is announced.
 */
export function Field({
  label,
  hint,
  error,
  required = false,
  optional = false,
  id,
  className,
  children,
}: FieldProps) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const hasError = error !== undefined && error !== null && error !== false && error !== '';
  const describedBy = clsx(hint ? hintId : false, hasError && errorId) || undefined;

  const control: FieldControlProps = {
    id: controlId,
    'aria-describedby': describedBy,
    'aria-invalid': hasError ? true : undefined,
    required: required || undefined,
  };

  let rendered: ReactNode;
  if (typeof children === 'function') {
    rendered = children(control);
  } else if (isValidElement(children)) {
    rendered = cloneElement(children, control);
  } else {
    rendered = children;
  }

  return (
    <div className={clsx('ui-field', className)}>
      <label className="ui-field__label" htmlFor={controlId}>
        {label}
        {optional ? <span className="ui-field__optional">(optional)</span> : null}
      </label>
      {hint ? (
        <p className="ui-field__hint" id={hintId}>
          {hint}
        </p>
      ) : null}
      {rendered}
      <div aria-live="polite">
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

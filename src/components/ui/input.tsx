import clsx from 'clsx';
import { ChevronDown } from 'lucide-react';
import type { ComponentProps } from 'react';

/** A single-line text input. Give it a `type`, an `autoComplete` token and, inside a Field, nothing else. */
export function Input({ className, type = 'text', ...rest }: ComponentProps<'input'>) {
  return <input {...rest} type={type} className={clsx('ui-control', className)} />;
}

export function Textarea({ className, rows = 5, ...rest }: ComponentProps<'textarea'>) {
  return <textarea {...rest} rows={rows} className={clsx('ui-control', className)} />;
}

/** A native select, styled. Pass `<option>` elements as children. */
export function Select({ className, children, ...rest }: ComponentProps<'select'>) {
  return (
    <span className="ui-select">
      <select {...rest} className={clsx('ui-control', className)}>
        {children}
      </select>
      <ChevronDown aria-hidden="true" />
    </span>
  );
}

export interface DateFieldProps extends Omit<ComponentProps<'input'>, 'type' | 'min' | 'max'> {
  /** Earliest date that can be chosen, as 'YYYY-MM-DD'. */
  min?: string;
  /** Latest date that can be chosen, as 'YYYY-MM-DD'. */
  max?: string;
}

/**
 * The browser's own date input: its picker is keyboard-operable, localised and
 * familiar on every phone. The value is a calendar date string, 'YYYY-MM-DD'.
 */
export function DateField({ className, ...rest }: DateFieldProps) {
  return <input {...rest} type="date" className={clsx('ui-control', className)} />;
}

'use client';

import { CircleAlert } from 'lucide-react';
import { useEffect, type ComponentProps, type ReactNode } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { DateField, Input, Select, Textarea } from '@/components/ui/input';
import { NumberStepper } from '@/components/ui/number-stepper';
import { checkedOf, errorFor, valueOf, valuesOf } from '@/lib/admin/form-state';
import { useActionForm } from './action-form';

// Fields bound to the enclosing ActionForm. Each one is the design system's
// Field around its control, with three things added: the message the action
// returned for this field, the value that was typed when the form comes back
// refused, and an id the summary can link to.
//
// `name` is the field's name in the action's schema; a dotted name
// (`guest.phone`) fills a nested object there.

interface BoundFieldProps {
  /** Name in the posted form and in the action's Zod schema. */
  name: string;
  label: ReactNode;
  /** Help shown under the label. */
  hint?: ReactNode;
  required?: boolean;
  /** Adds "(optional)" after the label. */
  optional?: boolean;
  className?: string;
}

function useBoundField(name: string) {
  const { state, fieldId, registerField } = useActionForm();
  useEffect(() => registerField(name), [name, registerField]);
  return { state, id: fieldId(name), error: errorFor(state, name) };
}

export interface TextFieldProps
  extends
    BoundFieldProps,
    Omit<ComponentProps<'input'>, 'name' | 'id' | 'defaultValue' | 'value' | 'className'> {
  /** The record's current value; what was typed replaces it after a refusal. */
  defaultValue?: string | null;
}

/** One line of text: a name, a phone number, an email address, an amount in rupees. */
export function TextField({
  name,
  label,
  hint,
  required,
  optional,
  className,
  defaultValue,
  ...input
}: TextFieldProps) {
  const { state, id, error } = useBoundField(name);
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      required={required}
      optional={optional}
      id={id}
      className={className}
    >
      <Input {...input} name={name} defaultValue={valueOf(state, name, defaultValue ?? '')} />
    </Field>
  );
}

export interface TextAreaFieldProps
  extends
    BoundFieldProps,
    Omit<ComponentProps<'textarea'>, 'name' | 'id' | 'defaultValue' | 'value' | 'className'> {
  defaultValue?: string | null;
}

/** Several lines of text: a note, a message, a reason. */
export function TextAreaField({
  name,
  label,
  hint,
  required,
  optional,
  className,
  defaultValue,
  ...textarea
}: TextAreaFieldProps) {
  const { state, id, error } = useBoundField(name);
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      required={required}
      optional={optional}
      id={id}
      className={className}
    >
      <Textarea {...textarea} name={name} defaultValue={valueOf(state, name, defaultValue ?? '')} />
    </Field>
  );
}

export interface SelectFieldProps
  extends
    BoundFieldProps,
    Omit<ComponentProps<'select'>, 'name' | 'id' | 'defaultValue' | 'value' | 'className'> {
  defaultValue?: string | null;
  /** `<option>` elements. */
  children: ReactNode;
}

/** One choice from a short list. */
export function SelectField({
  name,
  label,
  hint,
  required,
  optional,
  className,
  defaultValue,
  children,
  ...select
}: SelectFieldProps) {
  const { state, id, error } = useBoundField(name);
  const value = valueOf(state, name, defaultValue ?? '');
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      required={required}
      optional={optional}
      id={id}
      className={className}
    >
      {/* When React resets a form after its action, a select goes back to the choice it was
          first drawn with, not to its new defaultValue. A key makes it start again from the
          choice that was posted. */}
      <Select {...select} key={value} name={name} defaultValue={value}>
        {children}
      </Select>
    </Field>
  );
}

export interface DateInputFieldProps extends BoundFieldProps {
  /** 'YYYY-MM-DD', from src/lib/dates.ts. */
  defaultValue?: string | null;
  /** Earliest and latest day that can be chosen, 'YYYY-MM-DD'. */
  min?: string;
  max?: string;
}

/** A calendar day, through the browser's own date picker. */
export function DateInputField({
  name,
  label,
  hint,
  required,
  optional,
  className,
  defaultValue,
  min,
  max,
}: DateInputFieldProps) {
  const { state, id, error } = useBoundField(name);
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      required={required}
      optional={optional}
      id={id}
      className={className}
    >
      <DateField
        name={name}
        min={min}
        max={max}
        defaultValue={valueOf(state, name, defaultValue ?? '')}
      />
    </Field>
  );
}

export interface NumberFieldProps extends BoundFieldProps {
  /** What is being counted, in lower case, for the names of the minus and plus buttons: "adults". */
  itemLabel: string;
  defaultValue?: number;
  min?: number;
  max?: number;
}

/** A small whole number with minus and plus buttons: adults, children, villas. */
export function NumberField({
  name,
  label,
  hint,
  required,
  optional,
  className,
  itemLabel,
  defaultValue,
  min = 0,
  max = 99,
}: NumberFieldProps) {
  const { state, id, error } = useBoundField(name);
  const typed = Number.parseInt(valueOf(state, name, ''), 10);
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      required={required}
      optional={optional}
      id={id}
      className={className}
    >
      <NumberStepper
        name={name}
        itemLabel={itemLabel}
        min={min}
        max={max}
        defaultValue={Number.isNaN(typed) ? defaultValue : typed}
      />
    </Field>
  );
}

export interface CheckboxFieldProps {
  name: string;
  /** The text beside the box. */
  label: ReactNode;
  hint?: ReactNode;
  /** Whether the box starts ticked. */
  defaultChecked?: boolean;
  /** The value posted when ticked. "on" unless given. */
  value?: string;
  className?: string;
}

/** One yes-or-no choice. */
export function CheckboxField({
  name,
  label,
  hint,
  defaultChecked = false,
  value,
  className,
}: CheckboxFieldProps) {
  const { state, id, error } = useBoundField(name);
  return (
    <Checkbox
      id={id}
      name={name}
      value={value}
      label={label}
      hint={hint}
      error={error}
      defaultChecked={checkedOf(state, name, defaultChecked)}
      className={className}
    />
  );
}

export interface CheckboxOption {
  value: string;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}

export interface CheckboxGroupFieldProps {
  /** Every box posts under this one name; the schema reads them as a list (`formUnitIds()`). */
  name: string;
  /** The question the group answers: "Which villas?". */
  legend: ReactNode;
  hint?: ReactNode;
  options: readonly CheckboxOption[];
  /** The values ticked to start with. */
  defaultValues?: readonly string[];
  className?: string;
}

/** Several boxes under one question, such as the villas of a booking. */
export function CheckboxGroupField({
  name,
  legend,
  hint,
  options,
  defaultValues = [],
  className,
}: CheckboxGroupFieldProps) {
  const { state, id, error } = useBoundField(name);
  const ticked = valuesOf(state, name, defaultValues);
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ');

  return (
    <fieldset
      id={id}
      tabIndex={-1}
      className={className}
      aria-describedby={describedBy || undefined}
    >
      <legend className="ui-field__label">{legend}</legend>
      {hint ? (
        <p className="ui-field__hint mt-2" id={hintId}>
          {hint}
        </p>
      ) : null}
      <div className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {options.map((option) => (
          <Checkbox
            key={option.value}
            name={name}
            value={option.value}
            label={option.label}
            hint={option.hint}
            disabled={option.disabled}
            defaultChecked={ticked.includes(option.value)}
          />
        ))}
      </div>
      <div aria-live="polite">
        {error ? (
          <p className="ui-field__error mt-2" id={errorId}>
            <CircleAlert aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : null}
      </div>
    </fieldset>
  );
}

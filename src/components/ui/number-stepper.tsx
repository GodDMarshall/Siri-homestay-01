'use client';

import clsx from 'clsx';
import { Minus, Plus } from 'lucide-react';
import { useState, useSyncExternalStore, type ComponentProps } from 'react';

export interface NumberStepperProps extends Omit<
  ComponentProps<'input'>,
  'type' | 'value' | 'defaultValue' | 'onChange' | 'min' | 'max' | 'step'
> {
  /** What is being counted, in lower case, for the button names: "adults" gives "One more: adults". */
  itemLabel: string;
  defaultValue?: number;
  min?: number;
  max?: number;
  step?: number;
  onValueChange?: (value: number) => void;
}

const noopSubscribe = () => () => {};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * A whole number with a minus and a plus button, for counts such as guests.
 * It stays an ordinary number input underneath: it can be typed into, it posts
 * with the form, and it works before the page is interactive (the buttons appear
 * once they can do something).
 */
export function NumberStepper({
  itemLabel,
  defaultValue,
  min = 0,
  max = 99,
  step = 1,
  onValueChange,
  onBlur,
  className,
  disabled,
  ...rest
}: NumberStepperProps) {
  // Text, not a number: the field may be empty for a moment while someone retypes it.
  const [text, setText] = useState(() => String(clamp(defaultValue ?? min, min, max)));
  const ready = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );

  const parsed = Number.parseInt(text, 10);
  const value = Number.isNaN(parsed) ? min : clamp(parsed, min, max);

  function commit(next: number) {
    const bounded = clamp(next, min, max);
    setText(String(bounded));
    onValueChange?.(bounded);
  }

  return (
    <div className={clsx('ui-stepper', className)} data-ready={ready ? '' : undefined}>
      <button
        type="button"
        className="ui-stepper__button"
        aria-label={`One fewer: ${itemLabel}`}
        disabled={disabled || value <= min}
        onClick={() => commit(value - step)}
      >
        <Minus aria-hidden="true" />
      </button>
      <input
        {...rest}
        type="number"
        inputMode="numeric"
        className="ui-stepper__input"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={text}
        onChange={(event) => {
          const raw = event.target.value;
          setText(raw);
          const typed = Number.parseInt(raw, 10);
          if (!Number.isNaN(typed)) onValueChange?.(clamp(typed, min, max));
        }}
        onBlur={(event) => {
          commit(value);
          onBlur?.(event);
        }}
      />
      <button
        type="button"
        className="ui-stepper__button"
        aria-label={`One more: ${itemLabel}`}
        disabled={disabled || value >= max}
        onClick={() => commit(value + step)}
      >
        <Plus aria-hidden="true" />
      </button>
    </div>
  );
}

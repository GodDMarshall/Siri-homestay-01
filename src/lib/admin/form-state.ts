// The one shape every dashboard form gets back from its Server Action. The same
// object serves `useActionState` in the browser and the full re-render of a
// form that was posted without JavaScript.
//
// Pure: safe to import in client components.

/** Messages by field name. Nested fields use dotted names: `guest.phone`, `unitIds.0`. */
export type FieldErrors = Record<string, string[]>;

/** What was typed, by field name, so a refused form can be shown again as it was. */
export type FormValues = Record<string, string | string[]>;

export interface FormState {
  /** True only after an action that succeeded and stayed on the page. */
  ok: boolean;
  /** One or two plain sentences for the top of the form. Empty when there is nothing to say. */
  message: string;
  /** Extra lines under the message, for example each booking that is in the way. */
  details: string[];
  fieldErrors: FieldErrors;
  /** The submitted values after a refusal (never passwords). Empty otherwise. */
  values: FormValues;
  /**
   * What kind of refusal it was, for a form that wants to react to one in
   * particular: `validation`, `not_found`, `unit_unavailable`,
   * `invalid_transition`, `not_allowed`, `refused`, `fault` (the website
   * failed; the details are in the server log), or a conflict code of the
   * booking core such as `unit_has_future_allocations`. Null otherwise.
   */
  code: string | null;
  /** The action wants a yes before it runs (see ConfirmSubmit). Nothing was changed. */
  needsConfirmation: boolean;
}

/** The state of a form nobody has submitted yet. Pass it to `ActionForm` or `useActionState`. */
export const IDLE_FORM_STATE: FormState = Object.freeze({
  ok: false,
  message: '',
  details: [],
  fieldErrors: {},
  values: {},
  code: null,
  needsConfirmation: false,
});

/** A success that stays on the page. The form goes back to the record's own values. */
export function successState(message: string): FormState {
  return { ...IDLE_FORM_STATE, ok: true, message, details: [], fieldErrors: {}, values: {} };
}

export interface FailureDetails {
  fieldErrors?: FieldErrors;
  details?: string[];
  values?: FormValues;
  code?: string;
}

/** A refusal: nothing was saved, and `message` says why and what to do next. */
export function failureState(message: string, extra: FailureDetails = {}): FormState {
  return {
    ok: false,
    message,
    details: extra.details ?? [],
    fieldErrors: extra.fieldErrors ?? {},
    values: extra.values ?? {},
    code: extra.code ?? 'refused',
    needsConfirmation: false,
  };
}

/** The action is waiting for a yes. Nothing was changed. */
export function confirmationState(values: FormValues): FormState {
  return { ...IDLE_FORM_STATE, details: [], fieldErrors: {}, values, needsConfirmation: true };
}

/** True when the state carries the values of a submission that did not go through. */
export function wasRefused(state: FormState): boolean {
  return !state.ok && (state.message !== '' || state.needsConfirmation);
}

/** The submitted value of a single-value field, or `fallback` when the form is fresh. */
export function valueOf(state: FormState, name: string, fallback = ''): string {
  if (!wasRefused(state)) return fallback;
  const value = state.values[name];
  if (value === undefined) return fallback;
  return Array.isArray(value) ? (value[0] ?? '') : value;
}

/** The submitted values of a field that can repeat (a set of checkboxes). */
export function valuesOf(
  state: FormState,
  name: string,
  fallback: readonly string[] = [],
): string[] {
  if (!wasRefused(state)) return [...fallback];
  const value = state.values[name];
  if (value === undefined) return [];
  return Array.isArray(value) ? [...value] : [value];
}

/**
 * Whether a checkbox was ticked in the submission. A box that is not ticked is
 * simply absent from a posted form, so after a refusal "absent" means "off".
 */
export function checkedOf(state: FormState, name: string, fallback = false): boolean {
  if (!wasRefused(state)) return fallback;
  return state.values[name] !== undefined;
}

/**
 * Every message for a field: its own and those of its numbered parts, so the
 * messages for `unitIds.0` and `unitIds.2` appear under the field `unitIds`.
 */
export function errorsFor(state: FormState, name: string): string[] {
  const messages: string[] = [];
  for (const [key, list] of Object.entries(state.fieldErrors)) {
    if (key !== name && !(key.startsWith(`${name}.`) && /^\d+$/.test(key.slice(name.length + 1)))) {
      continue;
    }
    for (const message of list) {
      if (!messages.includes(message)) messages.push(message);
    }
  }
  return messages;
}

/** The message to show under a field: the first one, or an empty string. */
export function errorFor(state: FormState, name: string): string {
  return errorsFor(state, name)[0] ?? '';
}

/** The field a message belongs to: `unitIds.0` belongs to `unitIds`. */
export function fieldOfErrorKey(key: string): string {
  return key.replace(/\.\d+$/, '');
}

/** Field messages as a flat list, one line per message, in the order they were reported. */
export function listFieldErrors(state: FormState): Array<{ field: string; message: string }> {
  const lines: Array<{ field: string; message: string }> = [];
  for (const [key, messages] of Object.entries(state.fieldErrors)) {
    const field = fieldOfErrorKey(key);
    for (const message of messages) {
      if (!lines.some((line) => line.field === field && line.message === message)) {
        lines.push({ field, message });
      }
    }
  }
  return lines;
}

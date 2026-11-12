import { describe, expect, it } from 'vitest';
import {
  IDLE_FORM_STATE,
  checkedOf,
  confirmationState,
  errorFor,
  errorsFor,
  failureState,
  fieldOfErrorKey,
  listFieldErrors,
  successState,
  valueOf,
  valuesOf,
  wasRefused,
} from '@/lib/admin/form-state';

describe('form states', () => {
  it('starts idle: nothing to say, nothing typed, not refused', () => {
    expect(IDLE_FORM_STATE).toEqual({
      ok: false,
      message: '',
      details: [],
      fieldErrors: {},
      values: {},
      code: null,
      needsConfirmation: false,
    });
    expect(wasRefused(IDLE_FORM_STATE)).toBe(false);
    expect(Object.isFrozen(IDLE_FORM_STATE)).toBe(true);
  });

  it('a success carries its message and forgets what was typed', () => {
    const state = successState('Saved.');
    expect(state.ok).toBe(true);
    expect(state.message).toBe('Saved.');
    expect(state.values).toEqual({});
    expect(wasRefused(state)).toBe(false);
  });

  it('a refusal keeps the values, the field messages, the details and a code', () => {
    const state = failureState('Nothing was saved.', {
      fieldErrors: { name: ['Enter a name.'] },
      details: ['Villa 2 is taken.'],
      values: { name: '' },
      code: 'validation',
    });
    expect(state).toMatchObject({ ok: false, code: 'validation', needsConfirmation: false });
    expect(wasRefused(state)).toBe(true);
    expect(failureState('No.').code).toBe('refused');
  });

  it('asking for a yes is not a failure message, and keeps the values', () => {
    const state = confirmationState({ id: 'abc' });
    expect(state.needsConfirmation).toBe(true);
    expect(state.message).toBe('');
    expect(wasRefused(state)).toBe(true);
    expect(valueOf(state, 'id')).toBe('abc');
  });
});

describe('reading values back into a form', () => {
  const refused = failureState('No.', {
    values: { name: 'Asha', villas: ['v1', 'v3'], single: ['only'], agree: 'on' },
  });

  it('uses the record value while the form is fresh or after a success', () => {
    expect(valueOf(IDLE_FORM_STATE, 'name', 'From the record')).toBe('From the record');
    expect(valueOf(successState('Saved.'), 'name', 'From the record')).toBe('From the record');
    expect(valuesOf(IDLE_FORM_STATE, 'villas', ['v2'])).toEqual(['v2']);
    expect(checkedOf(IDLE_FORM_STATE, 'agree', true)).toBe(true);
  });

  it('uses what was typed after a refusal', () => {
    expect(valueOf(refused, 'name', 'From the record')).toBe('Asha');
    expect(valueOf(refused, 'villas')).toBe('v1');
    expect(valuesOf(refused, 'villas', ['v2'])).toEqual(['v1', 'v3']);
    expect(valuesOf(refused, 'name')).toEqual(['Asha']);
    expect(valuesOf(refused, 'single')).toEqual(['only']);
  });

  it('treats a field that was not posted as empty after a refusal, except where a fallback text is wanted', () => {
    // A password is never echoed: its field falls back to the (empty) default.
    expect(valueOf(refused, 'password', '')).toBe('');
    expect(valuesOf(refused, 'missing', ['v2'])).toEqual([]);
    // An unticked box is absent from a posted form.
    expect(checkedOf(refused, 'agree')).toBe(true);
    expect(checkedOf(refused, 'newsletter', true)).toBe(false);
  });
});

describe('field messages', () => {
  const state = failureState('No.', {
    fieldErrors: {
      'guest.phone': ['Enter a phone number.'],
      unitIds: ['Choose at least one villa.'],
      'unitIds.0': ['Choose a villa.'],
      'unitIds.2': ['Choose a villa.', 'That villa is out of service.'],
      unitIdsExtra: ['Not mine.'],
    },
  });

  it('gathers the messages of a field and of its numbered parts', () => {
    expect(errorsFor(state, 'unitIds')).toEqual([
      'Choose at least one villa.',
      'Choose a villa.',
      'That villa is out of service.',
    ]);
    expect(errorFor(state, 'unitIds')).toBe('Choose at least one villa.');
    expect(errorFor(state, 'guest.phone')).toBe('Enter a phone number.');
  });

  it('does not mix up fields whose names start alike, or nested groups', () => {
    expect(errorsFor(state, 'unitIdsExtra')).toEqual(['Not mine.']);
    expect(errorFor(state, 'guest')).toBe('');
    expect(errorFor(state, 'nothing')).toBe('');
  });

  it('lists every message once for the summary, under the field it belongs to', () => {
    expect(fieldOfErrorKey('unitIds.2')).toBe('unitIds');
    expect(fieldOfErrorKey('guest.phone')).toBe('guest.phone');
    expect(listFieldErrors(state)).toEqual([
      { field: 'guest.phone', message: 'Enter a phone number.' },
      { field: 'unitIds', message: 'Choose at least one villa.' },
      { field: 'unitIds', message: 'Choose a villa.' },
      { field: 'unitIds', message: 'That villa is out of service.' },
      { field: 'unitIdsExtra', message: 'Not mine.' },
    ]);
  });
});

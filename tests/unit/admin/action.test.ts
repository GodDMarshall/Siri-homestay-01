import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { AdminUser } from '@/lib/auth/users';

// The wrapper is tested with stand-ins for the things that need a live request:
// the session check, the address hash, redirect, revalidation and the flash
// cookie. Its own logic, and the mapping of the booking core's errors, are real.

const calls = vi.hoisted(() => ({
  log: [] as string[],
  admin: null as AdminUser | null,
  ipHash: 'a'.repeat(64) as string | null,
  flash: [] as Array<{ message: string; tone: string }>,
}));

class RedirectSignal extends Error {
  constructor(readonly location: string) {
    super(`NEXT_REDIRECT ${location}`);
  }
}

vi.mock('@/lib/auth/guards', () => ({
  requireAdmin: async () => {
    calls.log.push('requireAdmin');
    if (!calls.admin) throw new RedirectSignal('/admin/login');
    return calls.admin;
  },
}));

vi.mock('@/lib/auth/users', () => ({
  actorFor: (admin: AdminUser) => ({ kind: 'admin', adminId: admin.id, label: admin.displayName }),
}));

vi.mock('@/lib/security/request', () => ({
  requestIpHash: async () => {
    calls.log.push('requestIpHash');
    return calls.ipHash;
  },
}));

vi.mock('next/navigation', () => ({
  redirect: (location: string) => {
    calls.log.push(`redirect ${location}`);
    throw new RedirectSignal(location);
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof RedirectSignal) throw error;
  },
}));

vi.mock('next/cache', () => ({
  revalidatePath: (path: string, type?: string) => {
    calls.log.push(`revalidatePath ${path} ${type ?? ''}`.trim());
  },
}));

vi.mock('@/lib/admin/flash', () => ({
  setFlash: async (message: string, tone: string) => {
    calls.log.push('setFlash');
    calls.flash.push({ message, tone });
  },
  clearFlash: async () => {
    calls.log.push('clearFlash');
  },
}));

const { adminAction, ownerAction, refused, saved, savedAndGo, CONFIRM_FIELD } =
  await import('@/lib/admin/action');
const { formId, formText, formWholeNumber } = await import('@/lib/admin/fields');
const { IDLE_FORM_STATE } = await import('@/lib/admin/form-state');
const {
  ConflictError,
  InvalidTransitionError,
  NotFoundError,
  UnitUnavailableError,
  ValidationError,
} = await import('@/lib/booking/errors');

const OWNER: AdminUser = {
  id: '0b0f3b52-9a59-4d0e-8c0b-0d6b1b6b3a01',
  email: 'owner@example.com',
  displayName: 'Test Owner',
  role: 'owner',
  isActive: true,
  sessionVersion: 1,
  failedLoginCount: 0,
  lockedUntil: null,
  lastLoginAt: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
};
const MANAGER: AdminUser = {
  ...OWNER,
  id: '0b0f3b52-9a59-4d0e-8c0b-0d6b1b6b3a02',
  role: 'manager',
  displayName: 'Test Manager',
};
const RECORD_ID = '0b0f3b52-9a59-4d0e-8c0b-0d6b1b6b3a99';

const schema = z.object({
  id: formId('the booking'),
  guest: z.object({ fullName: formText({ label: 'a name', min: 2, max: 60 }) }),
  adults: formWholeNumber({ label: 'the number of adults', min: 1, max: 40 }),
});

function form(fields: Record<string, string | string[]>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    for (const item of Array.isArray(value) ? value : [value]) data.append(name, item);
  }
  return data;
}

const VALID = { id: RECORD_ID, 'guest.fullName': 'Asha Rao', adults: '2' };

async function redirectOf(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (error) {
    if (error instanceof RedirectSignal) return error.location;
    throw error;
  }
}

beforeEach(() => {
  calls.log.length = 0;
  calls.flash.length = 0;
  calls.admin = OWNER;
  calls.ipHash = 'a'.repeat(64);
});

describe('who may run an action', () => {
  it('checks the session before anything else, and reads nothing of the form when it fails', async () => {
    calls.admin = null;
    const handler = vi.fn(async () => saved('never'));
    const data = form(VALID);
    const read = vi.spyOn(data, 'entries');
    const get = vi.spyOn(data, 'get');
    const action = adminAction(schema, handler);

    expect(await redirectOf(() => action(IDLE_FORM_STATE, data))).toBe('/admin/login');
    expect(calls.log).toEqual(['requireAdmin']);
    expect(handler).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });

  it('gives the handler the signed-in user, the actor and the address hash from the request', async () => {
    const handler = vi.fn(async () => saved('Saved.'));
    const data = form({ ...VALID, adminId: 'forged', actor: 'forged' });
    await adminAction(schema, handler)(IDLE_FORM_STATE, data);

    expect(calls.log.indexOf('requireAdmin')).toBe(0);
    expect(handler).toHaveBeenCalledTimes(1);
    const [input, context] = handler.mock.calls[0] as unknown as [unknown, Record<string, unknown>];
    expect(input).toEqual({ id: RECORD_ID, guest: { fullName: 'Asha Rao' }, adults: 2 });
    expect(context.admin).toBe(OWNER);
    expect(context.actor).toEqual({ kind: 'admin', adminId: OWNER.id, label: 'Test Owner' });
    expect(context.ipHash).toBe('a'.repeat(64));
    expect(context.audit).toEqual({ actor: context.actor, ipHash: context.ipHash });
    expect(context.formData).toBe(data);
  });

  it('an owner-only action tells a manager so, and runs for the owner', async () => {
    const handler = vi.fn(async () => saved('Reopened.'));
    const action = ownerAction(schema, handler);

    calls.admin = MANAGER;
    const refusedState = await action(IDLE_FORM_STATE, form(VALID));
    expect(refusedState).toMatchObject({ ok: false, code: 'not_allowed' });
    expect(refusedState.message).toMatch(/^Only the owner can do this\./);
    expect(handler).not.toHaveBeenCalled();
    expect(calls.log).toEqual(['requireAdmin']);

    calls.admin = OWNER;
    expect(await action(IDLE_FORM_STATE, form(VALID))).toMatchObject({
      ok: true,
      message: 'Reopened.',
    });
  });
});

describe('validation at the boundary', () => {
  it('returns each message under its field, keeps what was typed, and does not call the handler', async () => {
    const handler = vi.fn(async () => saved('never'));
    const state = await adminAction(schema, handler)(
      IDLE_FORM_STATE,
      form({ id: 'not-an-id', 'guest.fullName': ' ', adults: 'two', notes: 'keep me' }),
    );

    expect(handler).not.toHaveBeenCalled();
    expect(state.ok).toBe(false);
    expect(state.code).toBe('validation');
    expect(state.message).toBe(
      'Nothing was saved yet. Please check the details marked below and try again.',
    );
    expect(state.fieldErrors).toEqual({
      id: ['Choose the booking.'],
      'guest.fullName': ['Enter a name.'],
      adults: ['Enter the number of adults as a whole number.'],
    });
    expect(state.values).toEqual({
      id: 'not-an-id',
      'guest.fullName': ' ',
      adults: 'two',
      notes: 'keep me',
    });
    expect(calls.log).not.toContain('revalidatePath /admin layout');
  });

  it('never sends a password back, nor a field the action names as sensitive', async () => {
    const state = await adminAction(schema, async () => saved('never'), { sensitive: ['pin'] })(
      IDLE_FORM_STATE,
      form({ currentPassword: 'hunter2hunter2', newPassword: 'x', pin: '1234', adults: 'x' }),
    );
    expect(state.values).toEqual({ adults: 'x' });
    expect(JSON.stringify(state)).not.toContain('hunter2');
    expect(JSON.stringify(state)).not.toContain('1234');
  });

  it('puts a message about the form as a whole at the top', async () => {
    const whole = z
      .object({ a: formText({ label: 'a', max: 5 }) })
      .superRefine((_value, context) => {
        context.addIssue({ code: 'custom', message: 'Give a guest or choose one.' });
      });
    const state = await adminAction(whole, async () => saved('never'))(
      IDLE_FORM_STATE,
      form({ a: 'x' }),
    );
    expect(state.message).toBe('Give a guest or choose one.');
    expect(state.fieldErrors).toEqual({});
  });
});

describe('the confirmation step', () => {
  const action = adminAction(schema, async () => saved('Cancelled.'), { confirm: true });

  it('asks for a yes before running, and changes nothing', async () => {
    const state = await action(IDLE_FORM_STATE, form(VALID));
    expect(state).toMatchObject({ ok: false, message: '', needsConfirmation: true });
    expect(state.values).toEqual(VALID);
    expect(calls.log).not.toContain('revalidatePath /admin layout');
  });

  it('checks the form first: a mistake is reported before the question is asked', async () => {
    const state = await action(IDLE_FORM_STATE, form({ ...VALID, adults: '' }));
    expect(state.needsConfirmation).toBe(false);
    expect(state.code).toBe('validation');
  });

  it('runs once the yes is there', async () => {
    const state = await action(IDLE_FORM_STATE, form({ ...VALID, [CONFIRM_FIELD]: 'yes' }));
    expect(state).toMatchObject({ ok: true, message: 'Cancelled.', needsConfirmation: false });
    expect(await action(IDLE_FORM_STATE, form({ ...VALID, [CONFIRM_FIELD]: '  ' }))).toMatchObject({
      needsConfirmation: true,
    });
  });
});

describe('what the handler decides', () => {
  it('saved: a success state, and the dashboard is rendered afresh', async () => {
    const state = await adminAction(schema, async () => saved('Note added.'))(
      IDLE_FORM_STATE,
      form(VALID),
    );
    expect(state).toEqual({ ...IDLE_FORM_STATE, ok: true, message: 'Note added.' });
    expect(calls.log).toEqual([
      'requireAdmin',
      'requestIpHash',
      'clearFlash',
      'revalidatePath /admin layout',
    ]);
  });

  it('savedAndGo: sets the message for the next page, then redirects inside the dashboard', async () => {
    const action = adminAction(schema, async (input) =>
      savedAndGo(`/admin/reservations/${input.id}`, 'Booking SR-4M8T2X was created.'),
    );
    expect(await redirectOf(() => action(IDLE_FORM_STATE, form(VALID)))).toBe(
      `/admin/reservations/${RECORD_ID}`,
    );
    expect(calls.flash).toEqual([{ message: 'Booking SR-4M8T2X was created.', tone: 'success' }]);
    expect(calls.log.slice(-3)).toEqual([
      'revalidatePath /admin layout',
      'setFlash',
      `redirect /admin/reservations/${RECORD_ID}`,
    ]);
  });

  it('savedAndGo never leaves the dashboard, whatever it is given', async () => {
    for (const to of [
      'https://example.com/',
      '//example.com/admin',
      '/admin/../etc',
      '/',
      '/admin/login',
    ]) {
      const action = adminAction(schema, async () => savedAndGo(to));
      expect(await redirectOf(() => action(IDLE_FORM_STATE, form(VALID))), to).toBe('/admin');
    }
    expect(calls.flash).toEqual([]);
  });

  it('refused: a failure state with the page’s own message, fields and code; nothing revalidated', async () => {
    const state = await adminAction(schema, async () =>
      refused('Your password was not changed.', {
        fieldErrors: { currentPassword: ['The current password is not right.'] },
        code: 'wrong_password',
      }),
    )(IDLE_FORM_STATE, form(VALID));
    expect(state).toMatchObject({
      ok: false,
      message: 'Your password was not changed.',
      fieldErrors: { currentPassword: ['The current password is not right.'] },
      code: 'wrong_password',
      values: VALID,
    });
    expect(calls.log).not.toContain('revalidatePath /admin layout');
    expect(
      (await adminAction(schema, async () => refused('No.'))(IDLE_FORM_STATE, form(VALID))).code,
    ).toBe('refused');
  });

  it('a redirect thrown inside the handler passes straight through', async () => {
    const action = adminAction(schema, async () => {
      throw new RedirectSignal('/admin/login?signed-out=everywhere');
    });
    expect(await redirectOf(() => action(IDLE_FORM_STATE, form(VALID)))).toBe(
      '/admin/login?signed-out=everywhere',
    );
  });
});

describe('errors of the booking core become messages on the form', () => {
  const villa = { id: 'u3', code: 'villa-3', name: 'Villa 3' };
  async function run(error: Error) {
    return adminAction(schema, async () => {
      throw error;
    })(IDLE_FORM_STATE, form(VALID));
  }

  it('ValidationError: field messages from the core, values kept', async () => {
    const state = await run(new ValidationError({ checkOut: ['Choose a day after the arrival.'] }));
    expect(state).toMatchObject({
      ok: false,
      code: 'validation',
      fieldErrors: { checkOut: ['Choose a day after the arrival.'] },
      values: VALID,
    });
  });

  it('NotFoundError', async () => {
    const state = await run(new NotFoundError('reservation', RECORD_ID));
    expect(state.code).toBe('not_found');
    expect(state.message).toMatch(/^That booking could not be found\./);
  });

  it('UnitUnavailableError: nothing was saved, and what is in the way', async () => {
    const state = await run(
      new UnitUnavailableError({
        reason: 'taken',
        unit: villa,
        requested: { startsOn: '2027-03-01', endsOn: '2027-03-04' },
        conflicts: [
          {
            allocationId: 'a1',
            kind: 'block',
            unit: villa,
            startsOn: '2027-03-02',
            endsOn: '2027-03-03',
            reservation: null,
            reason: 'Painting',
            externalReference: null,
          },
        ],
      }),
    );
    expect(state.code).toBe('unit_unavailable');
    expect(state.message).toMatch(/Villa 3 is not free .* Nothing was saved\./);
    expect(state.details).toEqual(['Villa 3: blocked Tue 2 Mar to Wed 3 Mar 2027 (Painting).']);
    expect(state.values).toEqual(VALID);
  });

  it('InvalidTransitionError', async () => {
    const state = await run(
      new InvalidTransitionError({
        entity: 'reservation',
        from: 'cancelled',
        to: 'checked_in',
        allowed: [],
      }),
    );
    expect(state.code).toBe('invalid_transition');
    expect(state.message).toContain('"Cancelled"');
    expect(state.message).toContain('Nothing was changed');
  });

  it('ConflictError keeps its own code', async () => {
    const state = await run(
      new ConflictError('stay_not_started', 'This stay starts on 1 Mar 2027.'),
    );
    expect(state).toMatchObject({
      ok: false,
      code: 'stay_not_started',
      message: 'This stay starts on 1 Mar 2027.',
    });
  });

  it('recognises an error from another copy of the module by its kind', async () => {
    const lookalike = Object.assign(new Error('That guest could not be found.'), {
      kind: 'not_found',
      entity: 'guest',
      identifier: 'x',
    });
    expect((await run(lookalike)).code).toBe('not_found');
  });

  it('anything else is a fault: logged with a reference, reported without its details', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const fault = new TypeError('relation "app.secret_table" does not exist at 10.0.0.7');
      const state = await run(fault);

      expect(state.ok).toBe(false);
      expect(state.code).toBe('fault');
      expect(state.message).toMatch(/^Something went wrong on the website's side/);
      expect(state.values).toEqual(VALID);
      // Nothing of the error reaches the browser.
      expect(JSON.stringify(state)).not.toContain('secret_table');
      expect(JSON.stringify(state)).not.toContain('10.0.0.7');

      // The same reference is in the message and in the server log, with the error itself.
      const reference = /reference: ([2-9A-Z]{6})\.$/.exec(state.message)?.[1];
      expect(reference).toBeDefined();
      expect(logged).toHaveBeenCalledTimes(1);
      expect(String(logged.mock.calls[0]?.[0])).toContain(String(reference));
      expect(logged.mock.calls[0]?.[1]).toBe(fault);
      // Part of the work may have been saved: the screens are rendered afresh.
      expect(calls.log).toContain('revalidatePath /admin layout');
      expect(calls.flash).toEqual([]);
    } finally {
      logged.mockRestore();
    }
  });

  it('a refusal revalidates nothing and sets no message for the next page', async () => {
    await run(new NotFoundError('guest', 'x'));
    expect(calls.log).toEqual(['requireAdmin', 'requestIpHash', 'clearFlash']);
    expect(calls.flash).toEqual([]);
  });
});

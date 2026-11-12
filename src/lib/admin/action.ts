import 'server-only';
import { randomBytes } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect, unstable_rethrow } from 'next/navigation';
import type { z } from 'zod';
import type { Actor } from '@/lib/audit';
import { DASHBOARD_HOME, ownerOnlyProblem, safeNextPath } from '@/lib/auth/access';
import { requireAdmin } from '@/lib/auth/guards';
import { actorFor, type AdminUser, type ChangeContext } from '@/lib/auth/users';
import { isBookingError } from '@/lib/booking/errors';
import { issuesToFieldErrors } from '@/lib/booking/validation';
import { requestIpHash } from '@/lib/security/request';
import { describeBookingError } from './errors';
import { clearFlash, setFlash, type FlashTone } from './flash';
import { formDataToObject, formValuesForRefill } from './form-data';
import {
  confirmationState,
  failureState,
  successState,
  type FieldErrors,
  type FormState,
} from './form-state';

// The wrapper every dashboard Server Action is written with. It does, in this
// order, the things an action must never forget:
//
//   1. requireAdmin(): nobody who is not signed in gets any further, and
//      nothing of the form is read before that;
//   2. the owner check, for actions only the owner may run;
//   3. the Actor and the address hash for the audit log, taken from the session
//      and the request, never from the form;
//   4. validation of the form with the action's Zod schema;
//   5. the confirmation step of a hard-to-undo action;
//   6. the handler, with the booking core's refusals turned into a form state,
//      and any other failure logged and reported on the form without its details;
//   7. after a success, a fresh render of the dashboard, and either a message
//      on the page or a redirect with a message that survives it.
//
// Usage (in a file that starts with 'use server'):
//
//   export const addNote = adminAction(
//     z.object({ id: formId('the enquiry'), note: formText({ label: 'a note', max: 2000 }) }),
//     async (input, { actor, ipHash }) => {
//       await addEnquiryNote(input.id, input.note, actor, ipHash);
//       return saved('Note added.');
//     },
//   );
//
// docs/ADMIN_UI.md has the full conventions and a worked example.

/** What a handler is given besides its validated input. */
export interface ActionContext {
  /** The signed-in dashboard user, re-read from the database for this request. */
  admin: AdminUser;
  /** Who is acting, for the audit log. Pass it to every booking function. */
  actor: Actor;
  /** Salted hash of the caller's address, or null. Pass it to every booking function. */
  ipHash: string | null;
  /** `{ actor, ipHash }`, the shape the user functions of src/lib/auth take. */
  audit: ChangeContext;
  /** The raw form, for the rare field a schema cannot describe. Prefer the validated input. */
  formData: FormData;
}

export type ActionOutcome =
  | { kind: 'saved'; message: string }
  | { kind: 'redirect'; to: string; message?: string; tone: FlashTone }
  | {
      kind: 'refused';
      message: string;
      fieldErrors?: FieldErrors;
      details?: string[];
      code?: string;
    };

/** The change was made and the person stays on the page: show `message` above the form. */
export function saved(message: string): ActionOutcome {
  return { kind: 'saved', message };
}

/**
 * The change was made and the person belongs somewhere else now (the new
 * booking's page, the list). `message` is shown there once. `to` must be a
 * dashboard path; anything else leads to Today.
 */
export function savedAndGo(
  to: string,
  message?: string,
  tone: FlashTone = 'success',
): ActionOutcome {
  return { kind: 'redirect', to, message, tone };
}

/**
 * Nothing was changed, for a reason the booking core does not know about (a
 * result of src/lib/auth that is not ok, a rule of the page itself).
 */
export function refused(
  message: string,
  extra: { fieldErrors?: FieldErrors; details?: string[]; code?: string } = {},
): ActionOutcome {
  return { kind: 'refused', message, ...extra };
}

export interface AdminActionOptions {
  /** Only the owner may run it. A manager gets a sentence saying so; nothing is read or changed. */
  ownerOnly?: boolean;
  /**
   * The action is hard to undo: it runs only when the form carries the field
   * `confirmed` (the yes of ConfirmSubmit). Without it the form comes back
   * asking for that yes, and nothing is changed.
   */
  confirm?: boolean;
  /** Field names whose values must not be sent back to the browser. Passwords never are. */
  sensitive?: readonly string[];
}

/** The signature `useActionState` and `ActionForm` expect. */
export type FormAction = (previous: FormState, formData: FormData) => Promise<FormState>;

/** The field ConfirmSubmit posts once the person has said yes. */
export const CONFIRM_FIELD = 'confirmed';

const VALIDATION_MESSAGE =
  'Nothing was saved yet. Please check the details marked below and try again.';

/** Six characters that are easy to read out: no 0, O, 1, I or L. */
function faultReference(): string {
  const alphabet = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  let reference = '';
  for (const byte of randomBytes(6)) reference += alphabet[byte % alphabet.length];
  return reference;
}

function faultMessage(reference: string): string {
  return `Something went wrong on the website's side, and this may not have been saved. Check what is recorded before you try again. If it keeps happening, tell whoever looks after the website and give them this reference: ${reference}.`;
}

/**
 * Makes a Server Action for a dashboard form. `schema` validates the posted
 * fields (build it from src/lib/admin/fields.ts); `handler` receives the parsed
 * input and does the work through the booking core.
 *
 * The handler returns `saved(...)`, `savedAndGo(...)` or `refused(...)`. It may
 * throw the booking core's typed errors: each becomes a clear message on the
 * form. Anything else it throws is a fault: it is written to the server log with
 * a short reference, and the form says that something went wrong and shows that
 * reference (state code `fault`).
 */
export function adminAction<Schema extends z.ZodType>(
  schema: Schema,
  handler: (input: z.output<Schema>, context: ActionContext) => Promise<ActionOutcome>,
  options: AdminActionOptions = {},
): FormAction {
  return async function action(_previous: FormState, formData: FormData): Promise<FormState> {
    // First, and outside any try/catch: it redirects by throwing.
    const admin = await requireAdmin();

    if (options.ownerOnly) {
      const problem = ownerOnlyProblem(admin);
      if (problem) return failureState(problem, { code: 'not_allowed' });
    }

    const ipHash = await requestIpHash();
    const actor = actorFor(admin);
    const values = formValuesForRefill(formData, options.sensitive);

    const parsed = schema.safeParse(formDataToObject(formData));
    if (!parsed.success) {
      const { fieldErrors, formErrors } = issuesToFieldErrors(parsed.error.issues);
      return failureState(formErrors[0] ?? VALIDATION_MESSAGE, {
        fieldErrors,
        details: formErrors.slice(1),
        values,
        code: 'validation',
      });
    }

    if (options.confirm) {
      const answer = formData.get(CONFIRM_FIELD);
      if (typeof answer !== 'string' || answer.trim() === '') return confirmationState(values);
    }

    // A confirmation left over from an earlier redirect must not appear beside this result.
    await clearFlash();

    let outcome: ActionOutcome;
    try {
      outcome = await handler(parsed.data, {
        admin,
        actor,
        ipHash,
        audit: { actor, ipHash },
        formData,
      });
    } catch (error) {
      // redirect() and notFound() work by throwing: let them through untouched.
      unstable_rethrow(error);
      if (isBookingError(error)) {
        const description = describeBookingError(error);
        return failureState(description.message, { ...description, values });
      }
      // A fault, not an answer. It is logged with a reference the person can
      // quote, and reported on the form: that works with and without
      // JavaScript, and keeps what was typed. Nothing of the error itself is
      // sent to the browser.
      const reference = faultReference();
      console.error(`[dashboard] An action failed. Reference ${reference}.`, error);
      // Part of the work may have been saved before the fault: show what is recorded.
      revalidatePath(DASHBOARD_HOME, 'layout');
      return failureState(faultMessage(reference), { values, code: 'fault' });
    }

    if (outcome.kind === 'refused') {
      return failureState(outcome.message, {
        fieldErrors: outcome.fieldErrors,
        details: outcome.details,
        values,
        code: outcome.code ?? 'refused',
      });
    }

    // Every dashboard screen reads the database when it renders; this makes the
    // browser drop what it had kept, the frame's counts included.
    revalidatePath(DASHBOARD_HOME, 'layout');

    if (outcome.kind === 'redirect') {
      if (outcome.message) await setFlash(outcome.message, outcome.tone);
      redirect(safeNextPath(outcome.to));
    }
    return successState(outcome.message);
  };
}

/** As `adminAction`, for a change only the owner may make (reopening a cancelled booking, settings, users). */
export function ownerAction<Schema extends z.ZodType>(
  schema: Schema,
  handler: (input: z.output<Schema>, context: ActionContext) => Promise<ActionOutcome>,
  options: Omit<AdminActionOptions, 'ownerOnly'> = {},
): FormAction {
  return adminAction(schema, handler, { ...options, ownerOnly: true });
}

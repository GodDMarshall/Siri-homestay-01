'use client';

import clsx from 'clsx';
import {
  createContext,
  useActionState,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { Notice } from '@/components/ui/notice';
import { IDLE_FORM_STATE, listFieldErrors, type FormState } from '@/lib/admin/form-state';

/** A Server Action made with `adminAction` (src/lib/admin/action.ts). */
export type FormAction = (previous: FormState, formData: FormData) => Promise<FormState>;

interface ActionFormContext {
  /** The result of the last submission, or the idle state. */
  state: FormState;
  /** True while the form is being submitted. */
  pending: boolean;
  /** The id a field of this form uses, so the summary can point at it. */
  fieldId: (name: string) => string;
  /** Called by a field wrapper when it mounts: the summary then links to it. */
  registerField: (name: string) => () => void;
}

const FormContext = createContext<ActionFormContext | null>(null);

/**
 * The state of the enclosing `ActionForm`. For client components that live
 * inside one: field wrappers, ConfirmSubmit, a page's own conditional parts.
 */
export function useActionForm(): ActionFormContext {
  const context = useContext(FormContext);
  if (!context) {
    throw new Error('This component must be rendered inside an <ActionForm>.');
  }
  return context;
}

export interface ActionFormProps extends Omit<ComponentProps<'form'>, 'action' | 'children'> {
  /** The Server Action the form posts to. */
  action: FormAction;
  /**
   * Hidden fields posted with the form, usually the id of the record being
   * changed. The action validates them like any other field and reads the
   * record again: a hidden field is never trusted.
   */
  hiddenFields?: Readonly<Record<string, string>>;
  /** Leave the summary out when the form shows its result some other way. */
  summary?: boolean;
  children: ReactNode;
}

/**
 * A form that posts to a Server Action and shows what came back: a summary at
 * the top (announced, and focused after a refusal), each message under its
 * field, and the typed values kept. It works without JavaScript: the same
 * state then arrives with a full reload of the page.
 */
export function ActionForm({
  action,
  hiddenFields,
  summary = true,
  className,
  children,
  ...rest
}: ActionFormProps) {
  const [state, formAction, pending] = useActionState(action, IDLE_FORM_STATE);
  const formId = useId();
  const [registered, setRegistered] = useState<readonly string[]>([]);

  const fieldId = useCallback(
    (name: string) => `${formId}-${name.replace(/[^A-Za-z0-9_-]/g, '-')}`,
    [formId],
  );
  const registerField = useCallback((name: string) => {
    setRegistered((names) => (names.includes(name) ? names : [...names, name]));
    return () => setRegistered((names) => names.filter((existing) => existing !== name));
  }, []);

  const context = useMemo<ActionFormContext>(
    () => ({ state, pending, fieldId, registerField }),
    [state, pending, fieldId, registerField],
  );

  return (
    <FormContext.Provider value={context}>
      <form
        {...rest}
        action={formAction}
        noValidate
        aria-busy={pending || undefined}
        className={clsx('flex flex-col gap-5', className)}
      >
        {hiddenFields
          ? Object.entries(hiddenFields).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))
          : null}
        {summary ? <FormSummary registered={registered} /> : null}
        {children}
      </form>
    </FormContext.Provider>
  );
}

/**
 * The result of the last submission, at the top of the form. After a refusal it
 * takes the focus, so a screen reader reads it and a keyboard user starts from
 * the top; each field message is listed, and links to its field.
 */
function FormSummary({ registered }: { registered: readonly string[] }) {
  const { state, fieldId } = useActionForm();
  const boxRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef<HTMLParagraphElement>(null);
  const lastState = useRef(state);

  useEffect(() => {
    if (lastState.current === state) return;
    lastState.current = state;
    // A success is announced politely. The live region is filled here, not by
    // React: it must exist, empty, before the text arrives.
    if (liveRef.current) liveRef.current.textContent = state.ok ? state.message : '';
    if (state.message === '') return;
    // After a success the focus stays where it is, unless it has nowhere to be:
    // the button that was pressed is gone or was switched off while the form was sent.
    const focusLost = !document.activeElement || document.activeElement === document.body;
    if (!state.ok || focusLost) boxRef.current?.focus();
  }, [state]);

  const fieldLines = listFieldErrors(state);
  const visible = state.message !== '' && !state.needsConfirmation;

  return (
    <>
      <p ref={liveRef} className="sr-only" role="status" aria-live="polite" />
      {visible ? (
        <div ref={boxRef} tabIndex={-1} data-form-summary={state.ok ? 'success' : 'error'}>
          <Notice tone={state.ok ? 'success' : 'error'} title={state.message}>
            {state.details.length > 0 ? (
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {state.details.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : null}
            {fieldLines.length > 0 ? (
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {fieldLines.map((line) => (
                  <li key={`${line.field}:${line.message}`}>
                    {registered.includes(line.field) ? (
                      <a className="link" href={`#${fieldId(line.field)}`}>
                        {line.message}
                      </a>
                    ) : (
                      line.message
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
          </Notice>
        </div>
      ) : null}
    </>
  );
}

/** The row of buttons at the foot of a form: the main action first. */
export function FormActions({ className, ...rest }: ComponentProps<'div'>) {
  return <div {...rest} className={clsx('flex flex-wrap items-center gap-3 pt-1', className)} />;
}

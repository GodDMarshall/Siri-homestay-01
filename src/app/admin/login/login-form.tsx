'use client';

import { useActionState, useEffect, useRef } from 'react';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { SubmitButton } from '@/components/ui/submit-button';
import { signIn, type LoginState } from './actions';

const INITIAL: LoginState = { message: '', email: '' };
const ERROR_ID = 'sign-in-error';

export interface LoginFormProps {
  /** Where to go after signing in. Checked again on the server; anything unsafe leads to Today. */
  next: string;
}

/**
 * Email, password and one button. It posts to a Server Action, so it works
 * before the page is interactive and without JavaScript. A refusal is one
 * message for the whole form: it never says which of the two was wrong.
 */
export function LoginForm({ next }: LoginFormProps) {
  const [state, formAction] = useActionState(signIn, INITIAL);
  const errorRef = useRef<HTMLDivElement>(null);
  const failed = state.message !== '';

  useEffect(() => {
    if (state.message !== '') errorRef.current?.focus();
  }, [state]);

  return (
    <form action={formAction} noValidate className="flex flex-col gap-5">
      {failed ? (
        <div ref={errorRef} tabIndex={-1} id={ERROR_ID}>
          <Notice tone="error" live>
            <p>{state.message}</p>
          </Notice>
        </div>
      ) : null}
      <input type="hidden" name="next" value={next} />
      <Field label="Email" id="sign-in-email">
        {(control) => (
          <Input
            {...control}
            aria-describedby={failed ? ERROR_ID : undefined}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            defaultValue={state.email}
          />
        )}
      </Field>
      <Field label="Password" id="sign-in-password">
        {(control) => (
          <Input
            {...control}
            aria-describedby={failed ? ERROR_ID : undefined}
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        )}
      </Field>
      <SubmitButton block loadingLabel="Signing in">
        Sign in
      </SubmitButton>
    </form>
  );
}

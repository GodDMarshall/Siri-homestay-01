'use client';

import { useFormStatus } from 'react-dom';
import { Button, type ButtonProps } from './button';

/**
 * The submit button of a form that posts to a Server Action. It shows the loading
 * state for as long as the enclosing form is being submitted.
 */
export function SubmitButton({ loading, children, ...rest }: Omit<ButtonProps, 'type'>) {
  const { pending } = useFormStatus();
  return (
    <Button {...rest} type="submit" loading={loading || pending}>
      {children}
    </Button>
  );
}

export interface EmailLinkProps {
  email: string;
  className?: string;
}

/**
 * A mailto: link that may wrap before the "@" in a narrow column instead of in
 * the middle of a word. The break opportunity is a <wbr>, so copying the address
 * still gives the exact address.
 */
export function EmailLink({ email, className }: EmailLinkProps) {
  const at = email.indexOf('@');
  return (
    <a className={className} href={`mailto:${email}`}>
      {at > 0 ? (
        <>
          {email.slice(0, at)}
          <wbr />
          {email.slice(at)}
        </>
      ) : (
        email
      )}
    </a>
  );
}

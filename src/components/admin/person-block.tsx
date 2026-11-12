import { LogOut, MonitorSmartphone } from 'lucide-react';
import { ROLE_LABELS } from '@/lib/admin/labels';
import { signOut, signOutEverywhere } from '@/lib/admin/session-actions';
import { ActionForm } from './action-form';
import styles from './admin.module.css';
import { ConfirmSubmit } from './confirm-submit';

export interface PersonBlockProps {
  /** The signed-in person's name and role. Nothing else about them is passed to the browser. */
  name: string;
  role: 'owner' | 'manager';
}

/**
 * Who is signed in, and the two ways out: this device only, or every device.
 * Both are forms that post to a Server Action; signing out is never a link.
 */
export function PersonBlock({ name, role }: PersonBlockProps) {
  return (
    <div className={styles.person}>
      <div className={styles.personRow}>
        <p className={styles.personWho}>
          <span className="sr-only">Signed in as </span>
          <span className={styles.personName}>{name}</span>
          <span className={styles.personRole}>{ROLE_LABELS[role]}</span>
        </p>
        <form action={signOut}>
          <button type="submit" className={styles.frameAction}>
            <LogOut aria-hidden="true" />
            Sign out
          </button>
        </form>
      </div>
      <ActionForm action={signOutEverywhere} className="gap-3">
        <ConfirmSubmit
          title="Sign out on every device?"
          description="This ends your session on every phone and computer, this one included. You will need your password to sign in again."
          confirmLabel="Yes, sign out everywhere"
          cancelLabel="No, stay signed in"
          plain
          className={`${styles.frameAction} ${styles.frameActionWide}`}
        >
          <MonitorSmartphone aria-hidden="true" />
          Sign out everywhere
        </ConfirmSubmit>
      </ActionForm>
    </div>
  );
}

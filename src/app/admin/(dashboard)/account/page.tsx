import type { Metadata } from 'next';
import { ActionForm, FormActions } from '@/components/admin/action-form';
import { ConfirmSubmit } from '@/components/admin/confirm-submit';
import { DefinitionList } from '@/components/admin/definition-list';
import { TextField } from '@/components/admin/form-fields';
import { PageHeader } from '@/components/admin/page-header';
import { RelativeTime } from '@/components/admin/relative-time';
import { SectionCard } from '@/components/admin/section-card';
import { SubmitButton } from '@/components/ui/submit-button';
import { ROLE_LABELS } from '@/lib/admin/labels';
import { signOutOtherDevices } from '@/lib/admin/session-actions';
import { requireAdmin } from '@/lib/auth/guards';
import { MIN_PASSWORD_LENGTH } from '@/lib/auth/password';
import { changePassword } from './actions';

export const metadata: Metadata = { title: 'My account' };

const ROLE_MEANING: Readonly<Record<'owner' | 'manager', string>> = {
  owner: 'Can do everything in the dashboard, including settings.',
  manager: 'Can look after enquiries, bookings and the calendar. Settings are for the owner.',
};

export default async function AccountPage() {
  const admin = await requireAdmin('/admin/account');
  const now = new Date();

  return (
    <>
      <PageHeader
        title="My account"
        description="Your own sign-in details. Each person who uses the dashboard has their own."
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <SectionCard title="Your details" className="xl:col-span-2">
          <DefinitionList
            layout="columns"
            items={[
              { label: 'Name', value: admin.displayName },
              { label: 'Email you sign in with', value: admin.email },
              { label: 'Role', value: ROLE_LABELS[admin.role], note: ROLE_MEANING[admin.role] },
              {
                label: 'Last signed in',
                value: admin.lastLoginAt ? <RelativeTime at={admin.lastLoginAt} now={now} /> : null,
              },
            ]}
          />
          <p className="mt-5 border-t border-line pt-4 text-sm text-ink-muted">
            To change your name or the email you sign in with, ask the person who looks after the
            website.
          </p>
        </SectionCard>

        <SectionCard
          title="Change your password"
          description="You will stay signed in here. Any other phone or computer is signed out."
        >
          <ActionForm action={changePassword}>
            {/* Tells a password manager which account these passwords belong to. Not posted: it has no name. */}
            <input
              type="email"
              autoComplete="username"
              defaultValue={admin.email}
              readOnly
              hidden
              aria-hidden="true"
            />
            <TextField
              name="currentPassword"
              label="Current password"
              type="password"
              autoComplete="current-password"
              required
            />
            <TextField
              name="newPassword"
              label="New password"
              type="password"
              autoComplete="new-password"
              hint={`At least ${MIN_PASSWORD_LENGTH} characters. Three or four words you can remember work well.`}
              required
            />
            <TextField
              name="repeatPassword"
              label="New password, once more"
              type="password"
              autoComplete="new-password"
              required
            />
            <FormActions>
              <SubmitButton loadingLabel="Changing">Change password</SubmitButton>
            </FormActions>
          </ActionForm>
        </SectionCard>

        <SectionCard
          title="Signed in somewhere else?"
          description="If you used a shared computer or have lost a phone, end every other session. You stay signed in on this device."
        >
          <ActionForm action={signOutOtherDevices}>
            <FormActions>
              <ConfirmSubmit
                title="Sign out your other devices?"
                description="Every other phone and computer signed in as you will have to sign in again with your password. This device stays signed in."
                confirmLabel="Yes, sign them out"
                cancelLabel="No, leave them"
              >
                Sign out my other devices
              </ConfirmSubmit>
            </FormActions>
          </ActionForm>
        </SectionCard>
      </div>
    </>
  );
}

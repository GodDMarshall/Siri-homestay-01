import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { AdminFrame } from '@/components/admin/admin-frame';
import { requireAdmin } from '@/lib/auth/guards';
import { countEnquiriesByStatus } from '@/lib/booking';

// The frame of every signed-in screen. Each section of the dashboard is a
// folder beside this file (see docs/ADMIN_UI.md).
//
// The check here is for the frame's own contents. It does not protect the
// pages: a layout is not re-run on every navigation, so every page, Server
// Action and Route Handler calls requireAdmin() itself.
export default async function DashboardLayout({ children }: { children: ReactNode }) {
  // A layout is not told its address. When the proxy forwards it, a session
  // that has ended elsewhere is sent to sign in and then back to the same page;
  // without it, signing in leads to Today. The value is only ever used as the
  // `next` of the sign-in page, which checks it again.
  const requestedPath = (await headers()).get('x-request-path') ?? undefined;
  const admin = await requireAdmin(requestedPath);
  const enquiries = await countEnquiriesByStatus();

  return (
    <AdminFrame
      person={{ name: admin.displayName, role: admin.role }}
      counts={{ enquiries: enquiries.new }}
    >
      {children}
    </AdminFrame>
  );
}

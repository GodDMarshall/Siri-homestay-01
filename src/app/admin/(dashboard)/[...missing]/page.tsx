import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireAdmin } from '@/lib/auth/guards';

export const metadata: Metadata = { title: 'Page not found' };

// Answers every address under /admin that no section claims. Signing in comes
// first, so someone who is not signed in learns nothing about which addresses
// exist; then the dashboard's own "not found" screen is shown inside the frame.
// A section's folder always wins over this one.
export default async function MissingDashboardPage() {
  await requireAdmin();
  notFound();
}

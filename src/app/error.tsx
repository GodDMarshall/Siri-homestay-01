'use client';

import { ErrorScreen } from '@/components/site/error-screen';

// Shown in place of any page that fails while rendering. The root layout stays.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorScreen error={error} onRetry={retry} />;
}

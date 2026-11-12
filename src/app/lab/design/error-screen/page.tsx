'use client';

import { ErrorScreen } from '@/components/site/error-screen';

// The screen that error.tsx and global-error.tsx show, rendered on demand so it
// can be reviewed without breaking a page. "Try again" does nothing here.
const SAMPLE_ERROR = Object.assign(new Error('Sample error for the style guide'), {
  digest: '1234567890',
});

export default function ErrorScreenPreview() {
  return <ErrorScreen error={SAMPLE_ERROR} onRetry={() => {}} />;
}

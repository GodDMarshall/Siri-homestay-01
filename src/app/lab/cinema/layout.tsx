import type { ReactNode } from 'react';
import { CinemaRoot } from '@/components/cinema/cinema-root';

// The test bench must work whatever the root layout does, so it brings the motion provider and
// the doorway overlay itself. Where the root layout already has a `CinemaRoot`, this inner one
// steps aside (see the component).
export default function CinemaLabLayout({ children }: { children: ReactNode }) {
  return <CinemaRoot>{children}</CinemaRoot>;
}

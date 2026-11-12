'use client';

import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  getMotionState,
  guardMotionAttribute,
  serverMotionState,
  setReducedMotion,
  subscribeMotion,
  type MotionState,
} from '@/lib/cinema/motion-store';

export interface MotionContextValue extends MotionState {
  /** Saves the visitor's "Reduce motion" choice and applies it at once. */
  setReduced: (reduce: boolean) => void;
}

const OUTSIDE_PROVIDER: MotionContextValue = {
  ...serverMotionState(false),
  setReduced: setReducedMotion,
};

const MotionContext = createContext<MotionContextValue | null>(null);

export interface MotionProviderProps {
  children: ReactNode;
  /**
   * The saved "Reduce motion" choice as the server read it from the cookie, so the switch is
   * already in the right position in the HTML. Optional: the client corrects it either way.
   */
  initialReduced?: boolean;
}

/**
 * Decides the motion tier once the page is in the browser and keeps `<html data-motion>` in step
 * with it. On the server and while hydrating every component sees the `still` tier with
 * `ready: false`; what the page looks like before that is decided by CSS alone.
 */
export function MotionProvider({ children, initialReduced = false }: MotionProviderProps) {
  const getServerSnapshot = useCallback(() => serverMotionState(initialReduced), [initialReduced]);
  const state = useSyncExternalStore(subscribeMotion, getMotionState, getServerSnapshot);

  useLayoutEffect(() => {
    if (!state.ready) return undefined;
    return guardMotionAttribute(() => getMotionState().tier);
  }, [state.ready, state.tier]);

  const value = useMemo<MotionContextValue>(
    () => ({ ...state, setReduced: setReducedMotion }),
    [state],
  );
  return <MotionContext value={value}>{children}</MotionContext>;
}

/**
 * The motion tier and the visitor's switch. Outside a `MotionProvider` it reports the `still`
 * tier, so a component used on a page without the provider simply does not move.
 */
export function useMotion(): MotionContextValue {
  return useContext(MotionContext) ?? OUTSIDE_PROVIDER;
}

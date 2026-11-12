'use client';

import clsx from 'clsx';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { focusMainHeading, playDoorway, type DoorwayRun } from '@/lib/cinema/doorway-run';
import {
  finishDoorway,
  getDoorwayRequest,
  getServerDoorwayRequest,
  recordDoorwayStats,
  subscribeDoorway,
} from '@/lib/cinema/doorway-store';
import styles from './cinema.module.css';

/**
 * The overlay that plays the journey through a doorway while the route changes underneath. It is
 * mounted once by `CinemaRoot` and renders nothing until a `DoorLink` starts a transition.
 *
 * The overlay is decoration: it is hidden from assistive technology, holds nothing focusable and
 * announces nothing. The route change itself is announced by the framework as usual, and focus
 * moves to the main heading of the room page when it is revealed.
 */
export function DoorwayTransition() {
  const request = useSyncExternalStore(
    subscribeDoorway,
    getDoorwayRequest,
    getServerDoorwayRequest,
  );
  const router = useRouter();
  const pathname = usePathname();

  const rootRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const doorOuterRef = useRef<HTMLDivElement>(null);
  const doorInnerRef = useRef<HTMLDivElement>(null);
  const doorImageRef = useRef<HTMLImageElement>(null);
  const doorSharpRef = useRef<HTMLImageElement>(null);
  const exteriorVeilRef = useRef<HTMLDivElement>(null);
  const portalOuterRef = useRef<HTMLDivElement>(null);
  const portalInnerRef = useRef<HTMLDivElement>(null);
  const roomImageRef = useRef<HTMLImageElement>(null);
  const roomVeilRef = useRef<HTMLDivElement>(null);

  const runRef = useRef<DoorwayRun | null>(null);
  /** Pathname the transition started on: a different one means the room page has rendered. */
  const startPathRef = useRef<string | null>(null);
  const pathnameRef = useRef(pathname);
  /** The transition ended before the room page arrived: focus its heading when it does. */
  const focusOnArrivalRef = useRef(false);

  useLayoutEffect(() => {
    if (!request) return undefined;
    const root = rootRef.current;
    const backdrop = backdropRef.current;
    const doorOuter = doorOuterRef.current;
    const doorInner = doorInnerRef.current;
    const doorImage = doorImageRef.current;
    const exteriorVeil = exteriorVeilRef.current;
    const portalOuter = portalOuterRef.current;
    const portalInner = portalInnerRef.current;
    const roomImage = roomImageRef.current;
    const roomVeil = roomVeilRef.current;
    if (
      !root ||
      !backdrop ||
      !doorOuter ||
      !doorInner ||
      !doorImage ||
      !exteriorVeil ||
      !portalOuter ||
      !portalInner ||
      !roomImage ||
      !roomVeil
    ) {
      finishDoorway(request.id);
      return undefined;
    }

    startPathRef.current = pathnameRef.current;
    focusOnArrivalRef.current = false;
    const run = playDoorway(
      {
        root,
        backdrop,
        doorOuter,
        doorInner,
        doorImage,
        doorSharp: doorSharpRef.current,
        exteriorVeil,
        portalOuter,
        portalInner,
        roomImage,
        roomVeil,
      },
      request,
      {
        navigate: () => router.push(request.href),
        reveal: () => {
          if (pathnameRef.current !== startPathRef.current) focusMainHeading();
          else focusOnArrivalRef.current = true;
        },
        done: () => finishDoorway(request.id),
      },
    );
    runRef.current = run;
    recordDoorwayStats({
      setupMs: run.setupMs,
      durationMs: run.plan.durationMs,
      zoom: run.plan.zoom,
      samples: run.plan.samples.length,
    });
    return () => {
      run.dispose();
      if (runRef.current === run) runRef.current = null;
    };
  }, [request, router]);

  useEffect(() => {
    if (pathnameRef.current === pathname) return;
    pathnameRef.current = pathname;
    runRef.current?.routeChanged();
    if (focusOnArrivalRef.current) {
      focusOnArrivalRef.current = false;
      focusMainHeading();
    }
  }, [pathname]);

  if (!request) return null;

  const baseSrc = request.originSrc ?? request.door.src;
  const sharpSrc = request.door.src === baseSrc ? null : request.door.src;

  return (
    <div
      ref={rootRef}
      className={styles.doorway}
      data-light={request.light}
      data-doorway-overlay=""
      aria-hidden="true"
    >
      <div ref={backdropRef} className={styles.doorwayBackdrop} />

      <div ref={doorOuterRef} className={styles.doorwayClip}>
        <div ref={doorInnerRef} className={styles.doorwayClip}>
          <picture>
            <img
              ref={doorImageRef}
              src={baseSrc}
              alt=""
              decoding="sync"
              draggable={false}
              className={styles.doorwayImage}
            />
          </picture>
          {sharpSrc ? (
            <picture>
              <img
                ref={doorSharpRef}
                src={sharpSrc}
                alt=""
                decoding="async"
                draggable={false}
                className={clsx(styles.doorwayImage, styles.doorwaySharp)}
              />
            </picture>
          ) : null}
          <div ref={exteriorVeilRef} className={styles.doorwayExteriorVeil} />
        </div>
      </div>

      <div ref={portalOuterRef} className={styles.doorwayClip}>
        <div ref={portalInnerRef} className={clsx(styles.doorwayClip, styles.doorwayOpening)}>
          <picture>
            <img
              ref={roomImageRef}
              src={request.room.src}
              alt=""
              decoding="async"
              draggable={false}
              className={styles.doorwayImage}
            />
          </picture>
          <div ref={roomVeilRef} className={styles.doorwayRoomVeil} />
        </div>
      </div>
    </div>
  );
}

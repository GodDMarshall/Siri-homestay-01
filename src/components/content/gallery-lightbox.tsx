'use client';

import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type TouchEvent,
} from 'react';
import styles from './gallery.module.css';
import { SLIDE_ATTRIBUTE, positionLabel, wrapIndex, type LightboxSlide } from './lightbox-model';

export interface GalleryLightboxProps {
  /** The photographs in the order their thumbnails appear. */
  slides: readonly LightboxSlide[];
  /** The thumbnails, rendered on the server. Each link carries the slide attribute. */
  children: ReactNode;
}

/** A sideways drag at least this long, in CSS pixels, turns to the next photograph. */
const SWIPE_DISTANCE = 48;

/** Marks the history entry the viewer adds while it is open. */
const HISTORY_KEY = 'shLightbox';

/**
 * Opens the photograph behind a thumbnail in a modal viewer. The thumbnails are
 * ordinary links to the largest JPEG, so without scripting they still lead to the
 * photograph. With scripting, the browser's <dialog> keeps focus inside, Escape
 * closes it, the arrow keys and the two buttons turn the pages, and focus goes back
 * to the thumbnail that was opened. Opening adds one entry to the browser's history,
 * so the Back button (or a phone's back gesture) closes the viewer instead of leaving
 * the gallery.
 */
export function GalleryLightbox({ slides, children }: GalleryLightboxProps) {
  const [index, setIndex] = useState<number | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const touchRef = useRef<{ x: number; y: number } | null>(null);
  /** True while the history entry added on opening is the current one. */
  const ownsHistoryEntry = useRef(false);
  const titleId = useId();
  const statusId = useId();

  const count = slides.length;
  const slide = index === null ? undefined : slides[index];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (index !== null && !dialog.open) {
      dialog.showModal();
    } else if (index === null && dialog.open) {
      dialog.close();
    }
  }, [index]);

  useEffect(() => {
    // Back or forward while the viewer is open: the entry is gone, so only close.
    function handlePopState() {
      ownsHistoryEntry.current = false;
      dialogRef.current?.close();
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  function step(by: number) {
    setIndex((current) => (current === null ? current : wrapIndex(current, by, count)));
  }

  function handleThumbnailClick(event: MouseEvent<HTMLDivElement>) {
    // A modified click keeps its meaning: open the photograph in a new tab or window.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>(`a[${SLIDE_ATTRIBUTE}]`);
    if (!link) return;
    const position = slides.findIndex((item) => item.id === link.getAttribute(SLIDE_ATTRIBUTE));
    if (position < 0) return;
    event.preventDefault();
    openerRef.current = link;
    setIndex(position);
    // The same address again, with a marker: going back from it closes the viewer.
    window.history.pushState({ ...window.history.state, [HISTORY_KEY]: true }, '');
    ownsHistoryEntry.current = true;
  }

  function handleClose() {
    const opener = openerRef.current;
    openerRef.current = null;
    setIndex(null);
    // Browsers restore focus themselves; this covers the ones that do not.
    if (opener?.isConnected && document.activeElement !== opener) {
      opener.focus();
    }
    // Closed from inside (Escape, the button, a click beside the photograph): drop the entry.
    if (ownsHistoryEntry.current) {
      ownsHistoryEntry.current = false;
      window.history.back();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    switch (event.key) {
      case 'ArrowRight':
        step(1);
        break;
      case 'ArrowLeft':
        step(-1);
        break;
      case 'Home':
        setIndex(0);
        break;
      case 'End':
        setIndex(count - 1);
        break;
      case 'Tab': {
        // The dialog already holds focus; this keeps Tab from leaving for the browser's own bar.
        const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (!first || !last) return;
        if (event.shiftKey && document.activeElement === first) {
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          first.focus();
        } else {
          return;
        }
        break;
      }
      default:
        return;
    }
    event.preventDefault();
  }

  function handleTouchStart(event: TouchEvent<HTMLDialogElement>) {
    const touch = event.touches.length === 1 ? event.touches[0] : undefined;
    touchRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  }

  function handleTouchEnd(event: TouchEvent<HTMLDialogElement>) {
    const start = touchRef.current;
    const end = event.changedTouches[0];
    touchRef.current = null;
    if (!start || !end || count < 2) return;
    const dx = end.clientX - start.x;
    const dy = end.clientY - start.y;
    if (Math.abs(dx) >= SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy) * 1.5) {
      step(dx < 0 ? 1 : -1);
    }
  }

  const sizes = slide ? `(min-width: ${slide.maxWidth}px) ${slide.maxWidth}px, 100vw` : undefined;

  return (
    <>
      <div onClick={handleThumbnailClick}>{children}</div>
      <dialog
        ref={dialogRef}
        className={`${styles.lightbox} surface-night`}
        aria-labelledby={titleId}
        aria-describedby={slide ? statusId : undefined}
        onClose={handleClose}
        onKeyDown={handleKeyDown}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onClick={(event) => {
          // A click beside the photograph lands on the dialog or on the empty stage.
          if (event.target instanceof Element && event.target.hasAttribute('data-dismiss')) {
            event.currentTarget.close();
          }
        }}
        data-dismiss=""
      >
        <h2 className="sr-only" id={titleId}>
          Photograph viewer
        </h2>
        {slide && index !== null ? (
          <>
            <div className={styles.bar}>
              <p className={styles.count} aria-hidden="true">
                {index + 1} <span>of</span> {count}
              </p>
              <button
                type="button"
                className={styles.control}
                aria-label="Close"
                onClick={() => dialogRef.current?.close()}
              >
                <X aria-hidden="true" />
              </button>
            </div>
            <figure className={styles.stage} data-dismiss="">
              <picture key={slide.id} className={styles.frame}>
                <source type="image/avif" srcSet={slide.avifSrcSet} sizes={sizes} />
                <source type="image/webp" srcSet={slide.webpSrcSet} sizes={sizes} />
                <img
                  src={slide.src}
                  width={slide.width}
                  height={slide.height}
                  alt={slide.alt}
                  decoding="async"
                  className={styles.photo}
                  style={{
                    maxWidth: `min(100%, ${slide.maxWidth}px)`,
                    backgroundColor: slide.dominantColor,
                  }}
                />
              </picture>
              <figcaption className={styles.caption}>{slide.caption}</figcaption>
            </figure>
            {count > 1 ? (
              <>
                <button
                  type="button"
                  className={`${styles.control} ${styles.previous}`}
                  aria-label="Previous photograph"
                  onClick={() => step(-1)}
                >
                  <ChevronLeft aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={`${styles.control} ${styles.next}`}
                  aria-label="Next photograph"
                  onClick={() => step(1)}
                >
                  <ChevronRight aria-hidden="true" />
                </button>
              </>
            ) : null}
            <p className="sr-only" id={statusId} aria-live="polite" aria-atomic="true">
              {positionLabel(index, count)}: {slide.caption}
            </p>
          </>
        ) : null}
      </dialog>
    </>
  );
}

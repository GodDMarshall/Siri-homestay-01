'use client';

import { Menu, X } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import styles from './admin.module.css';

const subscribeToNothing = () => () => {};

/**
 * Opens the menu panel as a modal dialog and puts the focus on its Close
 * control. Returns false when the panel is not there (the caller's link then
 * simply follows its address, which is the no-JavaScript way in).
 */
export function openAdminMenu(menuId: string): boolean {
  const panel = document.getElementById(menuId);
  if (!(panel instanceof HTMLDialogElement)) return false;
  if (!panel.open) {
    panel.showModal();
    panel.querySelector<HTMLElement>('[data-menu-close]')?.focus();
  }
  return true;
}

/** The menu's controls are links only as a fallback; as buttons they must also answer the space bar. */
function isSpaceKey(event: KeyboardEvent<HTMLAnchorElement>): boolean {
  if (event.key !== ' ') return false;
  event.preventDefault();
  return true;
}

export interface AdminMenuProps {
  /** Id of the panel: unique on the page, and the address of the no-JavaScript fallback. */
  menuId: string;
  /** The logo, shown at the top of the open menu where it sits in the top bar. */
  brand: ReactNode;
  /** The navigation, the person signed in and the sign-out buttons. */
  children: ReactNode;
}

/**
 * The Menu button of the phone's top bar and the full-screen panel it opens.
 *
 * With JavaScript the panel is a modal dialog: the focus stays inside, the page
 * behind is inert, Escape closes it and the focus returns to the button.
 * Without JavaScript, or before the page is interactive, the button is a link to
 * the panel and CSS shows the panel while it is the target of the address, so
 * every section stays within reach.
 */
export function AdminMenu({ menuId, brand, children }: AdminMenuProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const lastPathname = useRef(pathname);
  const enhanced = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );

  function hide() {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
  }

  // The panel was opened through its address before the page became interactive:
  // carry on as the dialog and take the fragment out of the address.
  useEffect(() => {
    if (window.location.hash !== `#${menuId}`) return;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    openAdminMenu(menuId);
  }, [menuId]);

  // Any navigation closes the menu, also one that did not start inside it (Back, Forward).
  useEffect(() => {
    if (lastPathname.current === pathname) return;
    lastPathname.current = pathname;
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
  }, [pathname]);

  return (
    <>
      <a
        className={styles.menuButton}
        href={`#${menuId}`}
        role="button"
        aria-haspopup="dialog"
        aria-controls={menuId}
        onClick={(event) => {
          if (openAdminMenu(menuId)) event.preventDefault();
        }}
        onKeyDown={(event) => {
          if (isSpaceKey(event)) openAdminMenu(menuId);
        }}
      >
        <Menu aria-hidden="true" />
        <span>Menu</span>
      </a>
      <dialog
        ref={dialogRef}
        id={menuId}
        className={`${styles.menu} surface-night`}
        aria-label="Menu"
        data-enhanced={enhanced ? '' : undefined}
        onClick={(event) => {
          // Following a link in the menu closes it, also one that leads to the page already open.
          const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
          if (link && link.getAttribute('role') !== 'button') hide();
        }}
      >
        <div className={styles.menuBar}>
          <span className={styles.topbarBrand}>{brand}</span>
          <a
            className={styles.menuButton}
            href="#main"
            role="button"
            data-menu-close=""
            onClick={(event) => {
              event.preventDefault();
              hide();
            }}
            onKeyDown={(event) => {
              if (isSpaceKey(event)) hide();
            }}
          >
            <X aria-hidden="true" />
            <span>Close</span>
          </a>
        </div>
        <div className={styles.menuBody}>{children}</div>
      </dialog>
    </>
  );
}

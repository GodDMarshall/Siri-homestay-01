'use client';

import { Menu, X } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import type { NavItem } from '@/content/site';
import { NavLinks } from './site-nav';

const subscribeToNothing = () => () => {};

/**
 * The two controls of the menu are links only as a fallback. As buttons they must
 * also answer the space bar, which on a link would scroll the page instead.
 */
function isSpaceKey(event: KeyboardEvent<HTMLAnchorElement>): boolean {
  if (event.key !== ' ') return false;
  event.preventDefault();
  return true;
}

export interface MobileMenuProps {
  /** Id of the menu panel. Unique on the page; it is also the address of the no-JavaScript fallback. */
  menuId: string;
  items: readonly NavItem[];
  /** The logo, shown at the top of the open menu where it sits in the header. */
  brand: ReactNode;
  /** The enquiry button and the contact lines under the links. */
  children: ReactNode;
}

/**
 * The menu button and the full-screen menu it opens on phones and tablets.
 *
 * With JavaScript the panel is a modal <dialog>: focus is trapped inside, the page
 * behind is inert, Escape closes it and focus goes back to the button. Without
 * JavaScript, or before the page is interactive, the button is still a link to the
 * panel and CSS shows the panel while it is the target of the address, so the
 * navigation is never out of reach.
 */
export function MobileMenu({ menuId, items, brand, children }: MobileMenuProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLAnchorElement>(null);
  const pathname = usePathname();
  const lastPathname = useRef(pathname);
  const enhanced = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );

  function show() {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    // Start on Close rather than on the logo, the first link in the panel.
    closeRef.current?.focus();
  }

  function hide() {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
  }

  // The visitor opened the fallback panel before the page became interactive:
  // carry on as the dialog, and take the fragment out of the address.
  useEffect(() => {
    if (window.location.hash !== `#${menuId}`) return;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, [menuId]);

  // A navigation that did not start inside the menu (back, forward) closes it too.
  useEffect(() => {
    if (lastPathname.current === pathname) return;
    lastPathname.current = pathname;
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
  }, [pathname]);

  return (
    <>
      <a
        className="site-header__menu-button"
        href={`#${menuId}`}
        role="button"
        aria-haspopup="dialog"
        aria-controls={menuId}
        onClick={(event) => {
          event.preventDefault();
          show();
        }}
        onKeyDown={(event) => {
          if (isSpaceKey(event)) show();
        }}
      >
        <Menu aria-hidden="true" />
        <span>Menu</span>
      </a>
      <dialog
        ref={dialogRef}
        id={menuId}
        className="site-menu surface-night"
        aria-label="Menu"
        data-enhanced={enhanced ? '' : undefined}
        onClick={(event) => {
          // Following any link in the menu closes it, also one that leads to the page already open.
          const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
          if (link && link.getAttribute('role') !== 'button') hide();
        }}
      >
        <div className="site-menu__bar shell-wide">
          <span className="site-menu__brand">{brand}</span>
          <a
            ref={closeRef}
            className="site-header__menu-button"
            href="#top"
            role="button"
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
        <div className="site-menu__body shell-wide">
          <nav aria-label="Main">
            <NavLinks items={items} className="site-menu__links" linkClassName="site-menu__link" />
          </nav>
          <div className="site-menu__foot">{children}</div>
        </div>
      </dialog>
    </>
  );
}

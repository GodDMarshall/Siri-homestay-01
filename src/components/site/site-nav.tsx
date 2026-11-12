'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { NavItem } from '@/content/site';

/** 'page' for the page itself, 'true' for the section it belongs to, undefined otherwise. */
export function currentState(pathname: string, href: string): 'page' | 'true' | undefined {
  if (pathname === href) return 'page';
  if (href !== '/' && pathname.startsWith(`${href}/`)) return 'true';
  return undefined;
}

export interface NavLinksProps {
  items: readonly NavItem[];
  className?: string;
  linkClassName?: string;
  /** Called when a link is followed, e.g. to close the menu that holds it. */
  onNavigate?: () => void;
}

/** A list of navigation links that marks where the visitor is with aria-current. */
export function NavLinks({ items, className, linkClassName, onNavigate }: NavLinksProps) {
  const pathname = usePathname();
  return (
    <ul className={className}>
      {items.map((item) => (
        <li key={item.href}>
          <Link
            href={item.href}
            className={linkClassName}
            aria-current={currentState(pathname, item.href)}
            onClick={onNavigate}
          >
            <span>{item.label}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

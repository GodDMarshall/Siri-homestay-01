// The dashboard's navigation, in the order an owner thinks: what is happening
// today, the guests and their stays, the homestay itself, the records, and the
// set-up. Every section of docs/ARCHITECTURE.md section 9 is listed here once.
//
// To add a section: add one item to the right group. The rail, the phone menu
// and the "current page" marking all read this list.
//
// Pure: imported by client components.

import {
  BedDouble,
  Bell,
  BookOpenCheck,
  CalendarDays,
  ClipboardCheck,
  History,
  IndianRupee,
  Inbox,
  Settings,
  Share2,
  Sun,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface AdminNavItem {
  /** Stable key: also the name of the count shown beside the item, when there is one. */
  key: string;
  label: string;
  /** Shorter label for the bar at the bottom of a phone. */
  shortLabel?: string;
  href: string;
  icon: LucideIcon;
  /** Shown to the owner only (the page itself must still call requireOwner()). */
  ownerOnly?: boolean;
}

export interface AdminNavGroup {
  /** Stable key for React. */
  key: string;
  /** Heading above the group; the first group has none. */
  label?: string;
  items: readonly AdminNavItem[];
}

export const ADMIN_HOME = '/admin';

export const ADMIN_NAV: readonly AdminNavGroup[] = [
  {
    key: 'now',
    items: [{ key: 'today', label: 'Today', href: ADMIN_HOME, icon: Sun }],
  },
  {
    key: 'stays',
    label: 'Guests and stays',
    items: [
      { key: 'enquiries', label: 'Enquiries', href: '/admin/enquiries', icon: Inbox },
      { key: 'bookings', label: 'Bookings', href: '/admin/reservations', icon: BookOpenCheck },
      { key: 'calendar', label: 'Calendar', href: '/admin/calendar', icon: CalendarDays },
      { key: 'guests', label: 'Guests', href: '/admin/guests', icon: Users },
    ],
  },
  {
    key: 'homestay',
    label: 'The homestay',
    items: [
      { key: 'villas', label: 'Villas', href: '/admin/villas', icon: BedDouble },
      { key: 'rates', label: 'Rates', href: '/admin/rates', icon: IndianRupee },
      { key: 'channels', label: 'Channels', href: '/admin/channels', icon: Share2 },
    ],
  },
  {
    key: 'records',
    label: 'Records',
    items: [
      { key: 'notices', label: 'Notices', href: '/admin/notifications', icon: Bell },
      { key: 'confirm', label: 'To confirm', href: '/admin/confirm', icon: ClipboardCheck },
      { key: 'history', label: 'History', href: '/admin/audit', icon: History },
    ],
  },
  {
    key: 'setup',
    label: 'Set-up',
    items: [
      {
        key: 'settings',
        label: 'Settings',
        href: '/admin/settings',
        icon: Settings,
        ownerOnly: true,
      },
      { key: 'account', label: 'My account', href: '/admin/account', icon: UserRound },
    ],
  },
];

/** The four screens used most, one tap away at the bottom of a phone. */
export const QUICK_NAV_KEYS: readonly string[] = ['today', 'enquiries', 'bookings', 'calendar'];

/** Every item, in order. */
export function allNavItems(groups: readonly AdminNavGroup[] = ADMIN_NAV): AdminNavItem[] {
  return groups.flatMap((group) => [...group.items]);
}

/** The groups a person may see: a manager does not get the owner-only items. */
export function navFor(role: 'owner' | 'manager'): AdminNavGroup[] {
  return ADMIN_NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.ownerOnly || role === 'owner'),
  })).filter((group) => group.items.length > 0);
}

export function quickNavFor(role: 'owner' | 'manager'): AdminNavItem[] {
  const items = allNavItems(navFor(role));
  return QUICK_NAV_KEYS.flatMap((key) => items.filter((item) => item.key === key));
}

/**
 * How an item relates to the page that is open: `page` when it is that page,
 * `section` when the page lies beneath it (/admin/reservations/123 under
 * Bookings), otherwise null. Today is only ever `page`: everything lies beneath
 * /admin.
 */
export function currentState(pathname: string, href: string): 'page' | 'section' | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (path === href) return 'page';
  if (href === ADMIN_HOME) return null;
  return path.startsWith(`${href}/`) ? 'section' : null;
}

/** The label of the section a page belongs to, for the phone's top bar. */
export function sectionLabel(pathname: string): string | null {
  for (const item of allNavItems()) {
    if (currentState(pathname, item.href)) return item.label;
  }
  return null;
}

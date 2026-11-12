'use client';

import { Menu } from 'lucide-react';
import Link, { useLinkStatus } from 'next/link';
import { usePathname } from 'next/navigation';
import { currentState, navFor, quickNavFor } from '@/lib/admin/nav';
import { openAdminMenu } from './admin-menu';
import styles from './admin.module.css';

/** Numbers shown beside navigation items, by the item's key: `{ enquiries: 3 }`. */
export type NavCounts = Readonly<Record<string, number>>;

/** What each count is a count of, for screen readers. */
const COUNT_MEANING: Readonly<Record<string, string>> = {
  enquiries: 'new',
};

function ariaCurrent(state: 'page' | 'section' | null): 'page' | 'true' | undefined {
  if (state === 'page') return 'page';
  return state === 'section' ? 'true' : undefined;
}

/** A small arc while the page behind a link is on its way. It appears only if that takes a moment. */
function PendingMark() {
  const { pending } = useLinkStatus();
  return pending ? <span className={styles.navPending} aria-hidden="true" /> : null;
}

function countText(key: string, count: number): string {
  const meaning = COUNT_MEANING[key];
  return meaning ? `${count} ${meaning}` : String(count);
}

export interface AdminNavProps {
  role: 'owner' | 'manager';
  counts?: NavCounts;
  /** Names the navigation; a page with two of them needs two names. */
  label: string;
}

/**
 * Every section of the dashboard, grouped the way an owner thinks. The link of
 * the page that is open carries `aria-current="page"`; on a page beneath a
 * section (a single booking), the section's link carries `aria-current="true"`.
 */
export function AdminNav({ role, counts = {}, label }: AdminNavProps) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className={styles.nav}>
      {navFor(role).map((group) => {
        const headingId = `nav-${label.replace(/\W+/g, '-').toLowerCase()}-${group.key}`;
        return (
          <div key={group.key}>
            {group.label ? (
              <p id={headingId} className={styles.navGroupLabel}>
                {group.label}
              </p>
            ) : null}
            <ul className={styles.navList} aria-labelledby={group.label ? headingId : undefined}>
              {group.items.map((item) => {
                const Icon = item.icon;
                const count = counts[item.key] ?? 0;
                return (
                  <li key={item.key}>
                    <Link
                      href={item.href}
                      className={styles.navLink}
                      aria-current={ariaCurrent(currentState(pathname, item.href))}
                    >
                      <Icon aria-hidden="true" />
                      <span className={styles.navText}>{item.label}</span>
                      <PendingMark />
                      {count > 0 ? (
                        <span className={styles.navCount}>
                          <span aria-hidden="true">{count > 99 ? '99+' : count}</span>
                          <span className="sr-only">({countText(item.key, count)})</span>
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

export interface QuickBarProps {
  role: 'owner' | 'manager';
  counts?: NavCounts;
  /** Id of the menu panel that "More" opens (see AdminMenu). */
  menuId: string;
}

/**
 * The bar at the bottom of a phone: the four screens used most, one tap from
 * anywhere and under the thumb, and "More" for the rest. "More" is a link to
 * the menu panel, so it works before the page is interactive and without
 * JavaScript; with it, the panel opens as a dialog.
 */
export function QuickBar({ role, counts = {}, menuId }: QuickBarProps) {
  const pathname = usePathname();
  return (
    <nav aria-label="Most used" className={`${styles.quickbar} surface-night`}>
      <ul className={styles.quickList}>
        {quickNavFor(role).map((item) => {
          const Icon = item.icon;
          const count = counts[item.key] ?? 0;
          return (
            <li key={item.key}>
              <Link
                href={item.href}
                className={styles.quickLink}
                aria-current={ariaCurrent(currentState(pathname, item.href))}
              >
                <span className={styles.quickIcon}>
                  <Icon aria-hidden="true" />
                  {count > 0 ? (
                    <span className={styles.quickCount} aria-hidden="true">
                      {count > 99 ? '99+' : count}
                    </span>
                  ) : null}
                </span>
                <span>
                  {item.shortLabel ?? item.label}
                  {count > 0 ? (
                    <span className="sr-only"> ({countText(item.key, count)})</span>
                  ) : null}
                </span>
              </Link>
            </li>
          );
        })}
        <li>
          <MoreLink menuId={menuId} />
        </li>
      </ul>
    </nav>
  );
}

function MoreLink({ menuId }: { menuId: string }) {
  return (
    <a
      href={`#${menuId}`}
      role="button"
      aria-haspopup="dialog"
      aria-controls={menuId}
      className={styles.quickLink}
      onClick={(event) => {
        if (openAdminMenu(menuId)) event.preventDefault();
      }}
      onKeyDown={(event) => {
        // A link by fallback, a button by role: a button also answers the space bar.
        if (event.key !== ' ') return;
        event.preventDefault();
        event.currentTarget.click();
      }}
    >
      <span className={styles.quickIcon}>
        <Menu aria-hidden="true" />
      </span>
      <span>More</span>
    </a>
  );
}

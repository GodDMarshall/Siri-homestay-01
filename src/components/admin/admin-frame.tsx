import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo } from '@/components/site/logo';
import { ADMIN_HOME } from '@/lib/admin/nav';
import { AdminMenu } from './admin-menu';
import { AdminNav, QuickBar, type NavCounts } from './admin-nav';
import styles from './admin.module.css';
import { PersonBlock } from './person-block';
import { RefreshOnReturn } from './refresh-on-return';

const MENU_ID = 'dashboard-menu';

export interface AdminFrameProps {
  /** The signed-in person: only the name and the role reach the browser. */
  person: { name: string; role: 'owner' | 'manager' };
  /** Numbers beside navigation items, by item key: `{ enquiries: 3 }`. */
  counts: NavCounts;
  children: ReactNode;
}

/**
 * The frame around every signed-in screen: night around, day inside.
 *
 * From 1024 px: a rail on the left with the logo, every section and the person
 * signed in. Below that: a top bar with the logo and the Menu, and a bar at the
 * bottom with the four screens used most. The page itself renders inside
 * `<main id="main">`, the target of the skip link.
 */
export function AdminFrame({ person, counts, children }: AdminFrameProps) {
  return (
    <div className={`${styles.frame} surface-night`}>
      <div className={styles.rail}>
        <Link href={ADMIN_HOME} className={styles.brand}>
          <Logo label="Siri Homestay dashboard, Today" className="h-11" />
          <span className={styles.brandLabel} aria-hidden="true">
            Dashboard
          </span>
        </Link>
        <AdminNav role={person.role} counts={counts} label="Dashboard" />
        <PersonBlock name={person.name} role={person.role} />
      </div>

      <header className={`${styles.topbar} surface-night`}>
        <Link href={ADMIN_HOME} className={styles.topbarBrand}>
          <Logo label="Siri Homestay dashboard, Today" className="h-9" />
        </Link>
        <AdminMenu
          menuId={MENU_ID}
          brand={<Logo label="Siri Homestay dashboard" className="h-9" />}
        >
          {/* Who is signed in comes first: it is the one thing the top bar has no room for. */}
          <PersonBlock name={person.name} role={person.role} />
          <AdminNav role={person.role} counts={counts} label="All sections" />
        </AdminMenu>
      </header>

      <main id="main" tabIndex={-1} className={`${styles.main} surface-day`}>
        <div className={styles.content}>{children}</div>
      </main>

      <QuickBar role={person.role} counts={counts} menuId={MENU_ID} />
      <RefreshOnReturn />
    </div>
  );
}

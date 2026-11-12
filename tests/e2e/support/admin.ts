// Signing in to the dashboard in browser tests, through the real sign-in form.
//
// Where the sign-in comes from:
//   1. the file named by E2E_ADMIN_FILE, when that is set;
//   2. .local/dev-admin.txt when E2E_BASE_URL is set (a server someone started
//      by hand, with a database prepared by `npm run dev` or `npm run db:prepare`);
//   3. .local/e2e-admin.txt otherwise (written by `npm run e2e:server`).
// The file holds the lines "Email: ..." and "Password: ...".
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page } from '@playwright/test';

export interface AdminLogin {
  email: string;
  password: string;
}

export const LOGIN_PATH = '/admin/login';
export const DASHBOARD_PATH = '/admin';

/** The sentence shown for an unknown email, a wrong password and a switched-off user alike. */
export const GENERIC_SIGN_IN_FAILURE =
  'That email and password do not match. Check both and try again.';

export function adminLoginFile(): string {
  const named = process.env.E2E_ADMIN_FILE;
  if (named) return resolve(named);
  return resolve(process.env.E2E_BASE_URL ? '.local/dev-admin.txt' : '.local/e2e-admin.txt');
}

/** The dashboard sign-in for this test run. Throws, saying where it looked, when there is none. */
export function adminLogin(): AdminLogin {
  const file = adminLoginFile();
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `No dashboard sign-in found at ${file}. Start the site with "npm run dev" or "npm run e2e:server" first, or point E2E_ADMIN_FILE at a file with "Email:" and "Password:" lines.`,
    );
  }
  const email = /^\s*Email:\s*(\S+)\s*$/m.exec(text)?.[1];
  const password = /^\s*Password:\s*(\S.*?)\s*$/m.exec(text)?.[1];
  if (!email || !password) {
    throw new Error(`${file} must contain the lines "Email: ..." and "Password: ...".`);
  }
  return { email, password };
}

/** Fills in the sign-in form and presses the button. Does not wait for what comes next. */
export async function submitSignIn(page: Page, login: AdminLogin): Promise<void> {
  await page.getByLabel('Email').fill(login.email);
  await page.getByLabel('Password').fill(login.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/**
 * Signs in through the real form and waits for the dashboard. With `next`, it
 * starts from the address a signed-out visit to that page is sent to, and ends
 * on that page.
 */
export async function signIn(
  page: Page,
  next?: string,
  login: AdminLogin = adminLogin(),
): Promise<void> {
  const target = next ?? DASHBOARD_PATH;
  await page.goto(
    target === DASHBOARD_PATH ? LOGIN_PATH : `${LOGIN_PATH}?next=${encodeURIComponent(target)}`,
  );
  await submitSignIn(page, login);
  await page.waitForURL((url) => url.pathname + url.search === target);
  await expect(page.locator('main#main')).toBeVisible();
}

/** Signs out with the frame's own button (the rail on a wide screen, the menu on a phone). */
export async function signOut(page: Page): Promise<void> {
  const inRail = page.getByRole('button', { name: 'Sign out', exact: true }).first();
  if (!(await inRail.isVisible())) {
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
  }
  await page
    .getByRole('button', { name: 'Sign out', exact: true })
    .filter({ visible: true })
    .click();
  await page.waitForURL((url) => url.pathname === LOGIN_PATH);
}

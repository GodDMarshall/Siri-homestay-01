import { expect, test } from '@playwright/test';
import postgres from 'postgres';
import { LOGIN_PATH, signIn } from './support/admin';

test('timing', async ({ page, browser }) => {
  const sql = postgres('postgres://postgres:postgres@127.0.0.1:54341/siri_dev_admin', { max: 1 });
  const start = Date.now();
  const at = () => String(Date.now() - start).padStart(6);
  await signIn(page);
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  await signIn(other);
  await page.getByRole('button', { name: 'Sign out everywhere' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign out on every device?' });
  await dialog.getByRole('button', { name: 'No, stay signed in' }).click();
  await expect(dialog).toBeHidden();
  await other.goto('/admin/account');
  await page.getByRole('button', { name: 'Sign out everywhere' }).click();
  await dialog.getByRole('button', { name: 'Yes, sign out everywhere' }).click();
  await page.waitForURL((url) => url.pathname === LOGIN_PATH);
  console.log(at(), 'A at login');
  const navigation = other.goto('/admin/account').then(() => console.log(at(), 'B again', other.url()));
  await new Promise((resolve) => setTimeout(resolve, 5000));
  const activity = await sql`
    select pid, state, wait_event_type, wait_event, (now() - state_change)::text as since, left(query, 100) as query
    from pg_stat_activity where datname = 'siri_dev_admin' and pid <> pg_backend_pid()`;
  for (const row of activity) {
    console.log(at(), 'db', row.pid, row.state, `${row.wait_event_type}/${row.wait_event}`, row.since, String(row.query).replace(/\s+/g, ' '));
  }
  // what does the server say to a plain request meanwhile?
  const t = Date.now();
  const res = await fetch('http://localhost:3150/api/health');
  console.log(at(), 'health', res.status, await res.text(), Date.now() - t, 'ms');
  const t2 = Date.now();
  const res2 = await fetch('http://localhost:3150/admin/login');
  await res2.text();
  console.log(at(), 'plain login', res2.status, Date.now() - t2, 'ms');
  await navigation;
  await sql.end();
  await otherContext.close();
});

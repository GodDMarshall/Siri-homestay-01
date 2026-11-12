import { test } from '@playwright/test';
import { signIn } from './support/admin';
import { expectAccessible, expectNoSidewaysScroll, waitForQuiet } from './support/checks';

test('kit page is accessible', async ({ page }) => {
  await signIn(page);
  await page.goto('/admin/account/kit');
  await waitForQuiet(page);
  await expectAccessible(page);
  await expectNoSidewaysScroll(page);
  // with errors showing
  await page.getByRole('button', { name: 'Save' }).click();
  await page.locator('[data-form-summary]').waitFor();
  await expectAccessible(page);
  // confirm dialog open
  await page.getByRole('button', { name: 'Owner thing' }).click();
  await page.getByRole('dialog').waitFor();
  await expectAccessible(page);
});

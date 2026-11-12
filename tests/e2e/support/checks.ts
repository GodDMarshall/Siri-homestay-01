// Shared checks for the browser tests: nothing blocked by the security policy,
// nothing thrown in the page, and no accessibility failures axe can detect.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

declare global {
  interface Window {
    __policyViolations?: string[];
  }
}

export interface PageWatch {
  /** Uncaught errors and console errors seen so far. */
  errors: string[];
  /** Requests the Content-Security-Policy refused, as "directive blocked-url". */
  policyViolations(): Promise<string[]>;
  /** Fails the test if anything above was recorded. */
  expectClean(): Promise<void>;
}

/** Start watching a page. Call before the first `page.goto`. */
export async function watchPage(page: Page): Promise<PageWatch> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`uncaught: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  await page.addInitScript(() => {
    window.__policyViolations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      window.__policyViolations?.push(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  const policyViolations = () => page.evaluate(() => window.__policyViolations ?? []);
  return {
    errors,
    policyViolations,
    async expectClean() {
      expect(await policyViolations(), 'requests blocked by the security policy').toEqual([]);
      expect(errors, 'errors in the page').toEqual([]);
    },
  };
}

/** WCAG 2.0, 2.1 and 2.2, levels A and AA, as far as axe can test them. */
export async function expectAccessible(
  page: Page,
  options: { exclude?: string[] } = {},
): Promise<void> {
  let builder = new AxeBuilder({ page }).withTags([
    'wcag2a',
    'wcag2aa',
    'wcag21a',
    'wcag21aa',
    'wcag22aa',
  ]);
  for (const selector of options.exclude ?? []) builder = builder.exclude(selector);
  const results = await builder.analyze();
  const summary = results.violations.map(
    (violation) =>
      `${violation.id}: ${violation.help} (${violation.nodes.length} place(s), first: ${violation.nodes[0]?.target.join(' ') ?? ''})`,
  );
  expect(summary, 'accessibility failures').toEqual([]);
}

/** Waits until the page has finished loading its scripts and gone quiet. */
export async function waitForQuiet(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
}

/** The page is not wider than the window (nothing causes sideways scrolling). */
export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'page is wider than the window').toBeLessThanOrEqual(1);
}

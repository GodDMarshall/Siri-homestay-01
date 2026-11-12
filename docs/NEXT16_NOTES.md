# Next.js 16.4.3 working notes

Read this before writing Next.js code here. It is a digest of the documentation bundled with the installed version (`node_modules/next/dist/docs/`, 474 files), not of anyone's memory of older versions.

- Doc paths below are relative to `node_modules/next/dist/docs/01-app/`. Open the cited file when the digest is not enough.
- **[v]** = also checked against the installed 16.4.3 on 12 Nov 2026 in a throwaway app (`.local/n16-probe`: `next dev`, `next typegen`, `tsc`, headless Chromium). No `next build` was run for these notes: anything about build output comes from the docs only.
- Every TypeScript example was compiled under this project's strict settings.

## 0. Five decisions that shape everything else

| Decision                                                               | Consequence                                                                                                                                      |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Cache Components is **off** (no `cacheComponents` in `next.config.ts`) | "Previous model": no `'use cache'`, `cacheLife`, PPR or `<Activity>` state keeping. `dynamic`, `revalidate`, `dynamicParams` exports still work. |
| A CSP nonce is set per request in `src/proxy.ts`                       | **Every HTML route must render dynamically**; the root layout guarantees it (section 3).                                                         |
| So every page is dynamic                                               | `<Link>` does not prefetch pages by default (section 8); each navigation is one short server round trip.                                         |
| Mutations go through Server Actions only                               | Authenticate, authorise and validate inside each action (sections 4, 13).                                                                        |
| React 19.3                                                             | `useActionState`, `use`, `ViewTransition`, `useEffectEvent` are plain `react` imports.                                                           |

## 1. `proxy.ts` (the file that replaced `middleware.ts`)

Docs: `01-getting-started/16-proxy.md`, `03-api-reference/03-file-conventions/proxy.md`, `02-guides/upgrading/version-16.md`.

- One file, `src/proxy.ts` (next to `app`). Export one function, named `proxy` or default. `middleware.ts` and `export function middleware` are deprecated.
- Signature `(request: NextRequest, event: NextFetchEvent)`; shorthand type `NextProxy` from `next/server`. Return `NextResponse.next()`, `.redirect()`, `.rewrite()`, any `Response`, or nothing.
- **Runtime is Node.js and cannot be configured**: `export const runtime` in this file throws. (`runtime = 'edge'` is deprecated everywhere.)
- Pass data to the app with _request_ headers: `NextResponse.next({ request: { headers } })`. `NextResponse.next({ headers })` sends them to the browser instead.
- `config.matcher` must be constants (analysed at build). Strings, or objects `{ source, has, missing }`. Without a matcher the proxy runs on everything, including `/_next/static` and `public/` files.
- Order: `headers()` in next.config, `redirects`, **proxy**, then filesystem routes.
- Server Actions are POSTs to the page they are used on: a matcher that skips a path skips its actions too. The proxy is never the security boundary.
- Next strips its internal headers (`rsc`, `next-router-prefetch`, ...) from `request.headers` inside the proxy; `has`/`missing` in the matcher still see them **[v]**.
- `fetch` cache options do nothing here; `revalidatePath`/`revalidateTag` cannot be called here; `after()` can.
- Unit testing: the docs name `unstable_doesProxyMatch`, but 16.4.3 exports **`unstable_doesMiddlewareMatch`** (plus `unstable_getResponseFromNextConfig`, `getRedirectUrl`, `isRewrite`) from `next/experimental/testing/server` **[v]**. Outside Next (tsx, Vitest) set `globalThis.AsyncLocalStorage` from `node:async_hooks` before importing it.

```ts
import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set('x-request-path', request.nextUrl.pathname);
  const response = NextResponse.next({ request: { headers } }); // visible to pages via headers()
  response.headers.set('X-Example', '1'); // visible to the browser
  return response;
}

export const config = {
  matcher: [
    { source: '/((?!_next/static|_next/image).*)', missing: [{ type: 'header', key: 'x-skip' }] },
  ],
};
```

**This project's `src/proxy.ts` against the docs.** File convention, export, signature, matcher shape, nonce generation and request-header forwarding all match the CSP guide: no API corrections. Measured with `unstable_doesMiddlewareMatch` **[v]**: it runs for every page, `/admin/*`, `/api/*` and action POSTs; it is skipped for `/media/*`, `/_next/static`, `/_next/image`, the icon files, `robots.txt`, `sitemap.xml`, `manifest.webmanifest`, and for every request carrying `next-router-prefetch` or `purpose: prefetch`. Behaviour corrections are listed in section 16.

## 2. Request-time APIs and prop types

Docs: `02-guides/upgrading/version-16.md` (Async Request APIs), `03-api-reference/03-file-conventions/page.md`, `layout.md`, `route.md`, `04-functions/cookies.md`, `headers.md`, `draft-mode.md`, `use-params.md`, `05-config/02-typescript.md`.

Synchronous access was **removed** in 16 (15 only warned).

| Value                                                                                                                      | Shape in 16.4                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `params` in pages, layouts, `route.ts` context, `generateMetadata`, `generateViewport`, `opengraph-image`/`icon` functions | `Promise<{ slug: string }>`                                                                       |
| `searchParams` (pages and `generateMetadata` only, never layouts)                                                          | `Promise<Record<string, string \| string[] \| undefined>>`, a plain object, not `URLSearchParams` |
| `cookies()`, `headers()`, `draftMode()` from `next/headers`                                                                | async functions                                                                                   |
| `id` in image functions using `generateImageMetadata`, `id` in `sitemap` using `generateSitemaps`                          | `Promise<string>`                                                                                 |
| `connection()` from `next/server`                                                                                          | `Promise<void>`: "wait for a real request" (replaces `unstable_noStore`)                          |

- Global type helpers, no import: `PageProps<'/stay/[slug]'>`, `LayoutProps<'/admin'>`, `RouteContext<'/api/x/[id]'>`. They are generated into `<distDir>/types` by `next dev`, `next build` or `next typegen`; plain `tsc` without one of those reports them as unknown.
- Route literals leave out route groups: `src/app/(site)/stay/[slug]/page.tsx` is `'/stay/[slug]'` and `(site)/layout.tsx` is `LayoutProps<'/'>` **[v]**.
- `headers()` is read-only. `cookies().set()`/`.delete()` work only in Server Actions and Route Handlers, never during render.
- Layouts do not re-render on navigation: no `searchParams`, no pathname. Read those in a client component with `useSearchParams()`/`usePathname()`.

```tsx
// Server page
export default async function Page({ params, searchParams }: PageProps<'/stay/[slug]'>) {
  const { slug } = await params;
  const { from } = await searchParams; // string | string[] | undefined
  return <h1>{typeof from === 'string' ? `${slug} from ${from}` : slug}</h1>;
}
```

```tsx
'use client';

import { use } from 'react';
import { useParams } from 'next/navigation';

// Client page: unwrap the promise with use(). Any client component can call useParams().
export default function Page({ params }: PageProps<'/admin/enquiries/[id]'>) {
  const { id } = use(params);
  const same = useParams<{ id: string }>().id;
  return <p>{id === same ? id : null}</p>;
}
```

Do not write `params.slug`, `searchParams.q`, `cookies().get(...)`, `headers().get(...)`. Write `(await params).slug`, `(await cookies()).get(...)`.

## 3. Rendering, caching and the CSP nonce

Docs: `01-getting-started/08-caching.md` (first screen), `03-api-reference/05-config/01-next-config-js/cacheComponents.md`, `02-guides/caching-without-cache-components.md`, `02-guides/content-security-policy.md`, `02-guides/building.md`, `04-glossary.md`.

**The default in 16.4.**

- Cache Components (`'use cache'`, `cacheLife`, `cacheTag`, Partial Prerendering, `<Activity>` navigation) is **opt-in**: `cacheComponents: true` plus `partialPrefetching: true`. `create-next-app` switches both on for new apps and the docs say they become the default in the next major, but this project does not set them. Do not write `'use cache'` here, and do not enable the flag to work around a problem: it changes the rules for every route, and the CSP guide states that PPR is incompatible with nonces.
- Without it, a route is prerendered at build time unless something makes it dynamic. `fetch` is not cached unless you pass `cache: 'force-cache'`. `unstable_cache` still works (marked "replaced by `use cache`").
- A route becomes dynamic through: `await cookies()`, `await headers()`, `await draftMode()`, reading `searchParams`, `await connection()`, `fetch(..., { cache: 'no-store' })`, `export const dynamic = 'force-dynamic'`, `export const revalidate = 0`, or a dynamic segment without `generateStaticParams`. Any of these **in a layout** makes every route under it dynamic.
- `next dev` renders everything on demand, so static-versus-dynamic mistakes only appear in a production build.

**What the Content-Security-Policy guide says.**

1. "You must use dynamic rendering to add nonces." A static page is built with no request, so its `<script>` tags carry no nonce. Under our policy (`'nonce-...' 'strict-dynamic'`) such a page is delivered with every script blocked: it shows, but never hydrates. The build does not fail.
2. Next reads the nonce from the `Content-Security-Policy` **request** header the proxy forwards and applies it by itself to framework scripts, page bundles, the inline scripts and styles it generates, and `<Script nonce>`. Do not add nonces to Next's own tags. **[v]** in dev: all of Next's scripts carried the nonce and an inline script without one was blocked.
3. With nonces there is no static optimisation, ISR or CDN caching of HTML.
4. Read it in a Server Component with `(await headers()).get('x-nonce')`.
5. `'unsafe-eval'` is needed in development only.

**Setup for this site** (public pages fetch nothing; the proxy sets a nonce on every request):

```tsx
// src/app/layout.tsx
import { headers } from 'next/headers';
import './globals.css';

export default async function RootLayout({ children }: LayoutProps<'/'>) {
  // A request-time API in the root layout makes every route render per request. The nonce-based
  // CSP needs that: a prerendered page would ship its scripts without the nonce.
  await headers();
  return (
    <html lang="en-IN">
      <body>{children}</body>
    </html>
  );
}
```

- Never add `export const dynamic = 'force-static'` or `'error'` to a page or layout: `headers()` then returns nothing and the page turns static.
- After `npm run build`, every page in the route table must show `ƒ` (including `/_not-found`). `○` is right only for `robots.txt`, `sitemap.xml`, `manifest.webmanifest` and `icon.svg`.
- `generateStaticParams` gains nothing here. For `/stay/[slug]` check the slug against the content list and call `notFound()` (**[v]** status 404 plus an automatic `noindex`).
- Client navigations fetch RSC payloads through the proxy and get a _new_ nonce, while the document keeps the policy of its first load. Only the root layout (rendered once per document) holds a nonce that matches. Prefetch requests skip the proxy, so `x-nonce` may be `null`: write `?? undefined`.
- Our own inline code: `<Script id="..." nonce={nonce} strategy="beforeInteractive">{'...'}</Script>` in the root layout runs before hydration **[v]** (`id` is required; `beforeInteractive` is only allowed in the root layout). A native `<script nonce={nonce}>` in `<head>` runs before first paint **[v]** but needs `dangerouslySetInnerHTML`, which our lint rule forbids.
- Because the root layout is already dynamic, a stored visitor choice ("Reduce motion") is simplest as a cookie read with `cookies()` there and rendered as an attribute on `<html>`: no inline script, no flash (`02-guides/preventing-flash-before-hydration.md`). An attribute that a script puts on `<html>` but JSX does not render is wiped by React in dev (Strict Mode) and after hydration errors.

## 4. Server Actions and forms

Docs: `01-getting-started/07-mutating-data.md`, `02-guides/server-actions.md`, `02-guides/forms.md`, `02-guides/data-security.md`, `03-api-reference/01-directives/use-server.md`, `02-components/form.md`, `04-functions/redirect.md`, `refresh.md`, `revalidatePath.md`, `revalidateTag.md`, `updateTag.md`, `after.md`, `05-config/01-next-config-js/serverActions.md`.

```ts
// actions.ts
'use server';

import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { z } from 'zod';
import { createEnquiry, sendEnquiryNotifications } from '@/lib/booking/enquiries';

const schema = z.object({ name: z.string().trim().min(2).max(120), email: z.email() });

export interface EnquiryState {
  message: string;
  fieldErrors: Partial<Record<'name' | 'email', string[]>>;
  values: { name: string; email: string };
}

export async function submitEnquiry(
  _previous: EnquiryState,
  formData: FormData,
): Promise<EnquiryState> {
  const values = {
    name: String(formData.get('name') ?? ''),
    email: String(formData.get('email') ?? ''),
  };
  const parsed = schema.safeParse(values);
  if (!parsed.success) {
    const { fieldErrors } = z.flattenError(parsed.error);
    return { message: 'Please check the marked fields.', fieldErrors, values };
  }
  const reference = await createEnquiry(parsed.data);
  after(() => sendEnquiryNotifications(reference)); // runs once the response has been sent
  redirect(`/enquire/sent?ref=${reference}`); // throws: keep it last and outside try/catch
}
```

```tsx
'use client';

import { useActionState } from 'react';
import { submitEnquiry, type EnquiryState } from './actions';

const initial: EnquiryState = { message: '', fieldErrors: {}, values: { name: '', email: '' } };

export function EnquiryForm() {
  const [state, formAction, pending] = useActionState(submitEnquiry, initial);
  const nameError = state.fieldErrors.name?.[0];
  return (
    <form action={formAction} noValidate>
      <label htmlFor="name">Your name</label>
      <input
        id="name"
        name="name"
        defaultValue={state.values.name}
        aria-invalid={nameError ? true : undefined}
        aria-describedby={nameError ? 'name-error' : undefined}
      />
      {nameError ? <p id="name-error">{nameError}</p> : null}
      <p aria-live="polite">{state.message}</p>
      <button type="submit" disabled={pending}>
        Send enquiry
      </button>
    </form>
  );
}
```

- `'use server'` at the top of a file turns every export into a POST endpoint; exports must be async functions. Client components may only import actions from such a file. An inline `'use server'` function inside a Server Component also works (its closure variables are encrypted).
- `useActionState(action, initial)` comes from `react` and changes the action signature to `(previousState, formData)`. It returns `[state, formAction, pending]`. `useFormStatus()` (from `react-dom`) works in a child of the form. Do not write `useFormState`.
- Progressive enhancement **[v]**: with JavaScript off the same form posts `multipart/form-data` to the page URL (React adds hidden `$ACTION_...` fields); a returned state re-renders the page with the errors, status 200; `redirect()` answers `303`. With JavaScript it is a `fetch` POST with a `next-action` header and `redirect()` becomes a client navigation (history push). CSP `form-action 'self'` is enough.
- React clears uncontrolled fields after an action, so return the submitted `values` and feed them to `defaultValue` **[v]**: that is also what keeps the input on a no-JavaScript round trip. `Object.fromEntries(formData)` contains the `$ACTION_` keys: read fields by name.
- Expected failures (validation, "those nights are taken") are **return values**. Throw only for bugs: thrown errors go to `error.tsx`, and in production the browser gets a digest, not the message.
- `redirect(path, type?)` throws `NEXT_REDIRECT` (`type` defaults to `'push'` in actions, `'replace'` elsewhere). `notFound()` also works in actions. If a `catch` might swallow them, call `unstable_rethrow(error)` as its first line.
- Built-in protection: POST only; the `Origin` host must equal `Host`/`X-Forwarded-Host` or the action is refused (**[v]** 500 "Invalid Server Actions request"). A request with **no** `Origin` header is let through with a warning **[v]**. Extra hosts go in `experimental.serverActions.allowedOrigins` (still under `experimental`; only needed when a reverse proxy does not forward the public host). Body limit 1 MB (`experimental.serverActions.bodySizeLimit`). Action ids are encrypted and unused actions are dropped, yet every action is a public endpoint: check the session, validate with Zod and rate-limit **inside** it.
- The client sends actions one at a time; `Promise.all` over actions does not parallelise.
- `after(callback)` from `next/server` runs after the response, also when the action redirected or threw. Inside actions and route handlers the callback may call `cookies()`/`headers()`; inside Server Components it may not. Its time budget is the route's `maxDuration`.
- `import Form from 'next/form'` with a string `action` is a GET form that navigates on the client with the fields as search params: the right tool for dashboard search and filters. Do not give it `method`, `encType` or `target`.
- Several server instances must share `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`. A tab opened before a deploy can hit "Failed to find Server Action": offer a retry.
- The docs' form examples use Zod 3 (`invalid_type_error`, `.flatten()`). We have Zod 4: `z.flattenError(error)`, `z.email()`.
- `next dev` prints every Server Function call with its arguments in the terminal **[v]** (development only).

After a mutation (all from `next/cache` unless noted):

| Call                                                                                     | Allowed in              | Effect                                                                              |
| ---------------------------------------------------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------- |
| `revalidatePath('/admin/enquiries')`; with a pattern `('/admin/enquiries/[id]', 'page')` | actions, route handlers | Invalidates the path; in an action the current page re-renders in the same response |
| `refresh()`                                                                              | actions only            | Re-renders the current route, invalidates nothing                                   |
| `updateTag('tag')`                                                                       | actions only            | Expires tagged cache entries now (read your own write)                              |
| `revalidateTag('tag', 'max')`                                                            | actions, route handlers | **Second argument is required in 16**; stale-while-revalidate                       |
| `(await cookies()).set(...)` / `.delete(...)`                                            | actions, route handlers | Also re-renders the current page                                                    |
| `router.refresh()` (`useRouter`)                                                         | client                  | Refetches the current route                                                         |

Dashboard pages are dynamic and uncached, so `refresh()` or `revalidatePath` on the current path is all they need; tags matter only for `fetch`/`unstable_cache` caching.

## 5. Metadata

Docs: `01-getting-started/14-metadata-and-og-images.md`, `03-api-reference/04-functions/generate-metadata.md`, `generate-viewport.md`, `03-file-conventions/01-metadata/` (`app-icons.md`, `opengraph-image.md`, `sitemap.md`, `robots.md`, `manifest.md`), `02-guides/json-ld.md`.

```tsx
// Root layout: defaults for every route
import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: 'Siri Homestay', template: '%s | Siri Homestay' },
  description: site.description,
};
export const viewport: Viewport = { themeColor: '#0d1712' };

// A static page
export const metadata: Metadata = { title: 'The estate', alternates: { canonical: '/estate' } };

// A dynamic segment
export async function generateMetadata({ params }: PageProps<'/stay/[slug]'>): Promise<Metadata> {
  const { slug } = await params;
  return { title: roomTitle(slug), alternates: { canonical: `/stay/${slug}` } };
}
```

- Server Components only; one of `metadata` or `generateMetadata` per segment; never write `<head>`, `<title>` or `<meta>` by hand in layouts.
- `metadataBase` is required as soon as any URL field is relative (build error otherwise). `'/estate'` resolves against it; canonical `'/'` renders without a trailing slash **[v]**.
- Merging is **shallow** and children inherit: a canonical set in the root layout becomes the canonical of every page that sets none. Set `alternates.canonical` per page. A page that sets `openGraph` replaces the parent's whole object (image, site name): spread a shared constant.
- `title.template` applies to child segments only and needs `title.default`. `title: { absolute: '...' }` ignores the template.
- `themeColor`, `colorScheme` and `viewport` belong in `export const viewport` (or `generateViewport`), not in `metadata`.
- Dashboard: `robots: { index: false, follow: false }` in `src/app/admin/layout.tsx`. Pages that answer 404 get `noindex` automatically **[v]**.
- Streaming metadata: on dynamic pages a slow `generateMetadata` is sent after the first HTML and its tags are appended to `<body>`; user agents in `htmlLimitedBots` (Twitterbot, Slackbot, Bingbot, ...) get it in `<head>`. With static `metadata` or a `generateMetadata` that only awaits `params` it landed in `<head>` **[v]**. Keep `generateMetadata` free of I/O; in tests use `page.title()` rather than parsing raw HTML.

| File in `src/app`                                             | Rules                                                                                                                                                                                                                             |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `favicon.ico`                                                 | Root of `app` only                                                                                                                                                                                                                |
| `icon.(ico\|jpg\|png\|svg)`                                   | Any segment; emits `<link rel="icon" href="/icon.svg?...">`. SVG is allowed                                                                                                                                                       |
| `apple-icon.(jpg\|png)`                                       | **No SVG**                                                                                                                                                                                                                        |
| `opengraph-image.(jpg\|png\|gif)` + `opengraph-image.alt.txt` | At most 8 MB or the build fails (`twitter-image`: 5 MB). A deeper segment's file wins                                                                                                                                             |
| `icon.tsx`, `apple-icon.tsx`, `opengraph-image.tsx`           | `ImageResponse` from `next/og`; export `size`, `contentType` (and `alt`); `params` is a Promise in 16; flexbox-only CSS; read local files with `readFile(join(process.cwd(), ...))`; built once unless they use request-time APIs |
| `sitemap.ts`                                                  | `export default function sitemap(): MetadataRoute.Sitemap`                                                                                                                                                                        |
| `robots.ts`                                                   | `MetadataRoute.Robots` (`rules`, `sitemap`)                                                                                                                                                                                       |
| `manifest.ts`                                                 | `MetadataRoute.Manifest`; served at `/manifest.webmanifest`, link added automatically **[v]**                                                                                                                                     |

`sitemap.ts`, `robots.ts` and `manifest.ts` are cached special Route Handlers: they run once at build time, so they bake in the build-time `NEXT_PUBLIC_SITE_URL` (section 12).

**JSON-LD.** The guide's advice: a native `<script type="application/ld+json">` in a layout or page, not `next/script`, with `<` escaped. It does not mention nonces. **[v]** under our policy a JSON-LD block without a nonce causes no CSP violation (browsers never execute that type), so no nonce is needed. Passing the JSON as children instead makes React log "Encountered a script tag" in dev **[v]**: keep `dangerouslySetInnerHTML` in the one reviewed component.

```tsx
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  // eslint-disable-next-line no-restricted-syntax -- the reviewed exception: JSON-LD is data
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
```

## 6. Fonts and CSS

Docs: `01-getting-started/13-fonts.md`, `03-api-reference/02-components/font.md`, `01-getting-started/11-css.md`.

- The docs only describe `next/font` (`next/font/google`, `next/font/local`): it self-hosts, preloads and generates a metric-adjusted fallback. `next/font/google` downloads the files while building. We use `@fontsource-variable/*` instead, which the docs treat as any package stylesheet: "stylesheets published by external packages can be imported anywhere in the `app` directory".

```ts
// src/app/layout.tsx, before globals.css
import '@fontsource-variable/fraunces/opsz.css'; // weight + optical size; family 'Fraunces Variable'
import '@fontsource-variable/manrope'; // weight; family 'Manrope Variable'
import './globals.css';
```

- Fraunces ships `index.css` (weight only), `opsz.css`, `soft.css`, `wonk.css`, `full.css`, `standard.css` and `-italic` variants; Manrope ships `index.css`. The files use `font-display: swap` and unicode-range subsets, and Next serves the `.woff2` files from `/_next/static`, which `font-src 'self'` allows.
- What plain CSS imports do not give you: no automatic `<link rel="preload">` and no adjusted fallback metrics. Declare a fallback stack in `@theme` and expect a swap on first load.
- Tailwind CSS 4 per the CSS guide: `postcss.config.mjs` with `'@tailwindcss/postcss': {}` (present), `@import 'tailwindcss';` in `globals.css` (present), `globals.css` imported once in the root layout. No `tailwind.config.js`.
- CSS order follows import order. Import global CSS in one place; do not let a tool sort imports. Global stylesheets are not removed on navigation, so page-specific rules belong in Tailwind classes or CSS Modules (`x.module.css`).
- "CSS still loads with JavaScript disabled in production, but JavaScript is required in development": test the no-JavaScript requirement, and CSS order, on a production build.

## 7. Images

Docs: `03-api-reference/03-file-conventions/public-folder.md`, `03-api-reference/02-components/image.md`, `05-config/03-eslint.md`, `05-config/01-next-config-js/images.md`.

- Pre-built `<picture>` elements pointing at `/media/...` need **nothing** in `next.config.ts`. Every `images.*` option configures only `next/image` and its `/_next/image` optimiser.
- Files in `public/` are served as they are, with `Cache-Control: public, max-age=0` by default. Our `headers()` rule for `/media/:path*` replaces that with the immutable policy **[v]**.
- Lint: `@next/next/no-img-element` (a warning, and we lint with `--max-warnings=0`) fires on every `<img>` **unless it is a direct JSX child of `<picture>`**, or the file is an `icon`/`opengraph-image` route (rule source: `node_modules/@next/eslint-plugin-next/dist/rules/no-img-element.js`). `<picture><source /><img /></picture>` passes; an `<img>` behind a fragment, a condition or a wrapper component does not.
- If `next/image` is ever used, 16 changed its defaults: `images.qualities` is `[75]`, `minimumCacheTTL` is 4 hours, a local `src` with a query string needs `images.localPatterns`, `images.domains` is deprecated (use `remotePatterns`), `next/legacy/image` is deprecated.

## 8. Navigation

Docs: `01-getting-started/04-linking-and-navigating.md`, `02-guides/prefetching.md`, `03-api-reference/02-components/link.md`, `04-functions/use-router.md`, `use-pathname.md`, `use-search-params.md`, `use-link-status.md`, `03-file-conventions/template.md`, `instrumentation-client.md`, `02-guides/view-transitions.md`.

| API                            | Facts for 16.4                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<Link>` props                 | `href`, `replace`, `scroll`, `prefetch`, `onNavigate`, `transitionTypes`. No child `<a>`. A plain `<a href="/stay">` to an internal page fails lint (`no-html-link-for-pages`)                                                                                                                                                                                                                      |
| `prefetch`                     | `'auto'`/`null` (default), `true`, `false`. **Production only.** Without Cache Components a static route is prefetched whole; a **dynamic route is not prefetched at all unless it has `loading.tsx`**, and then only down to that boundary. All our pages are dynamic: default links prefetch nothing. `prefetch={true}` (or `router.prefetch(href)`) fetches the full page and keeps it 5 minutes |
| `scroll`                       | Default `true`: scrolls to the new page's first element if it is out of view; back/forward restore the old position. Sticky and fixed elements are skipped when finding the target: set `scroll-padding-top` on `html` for a sticky header                                                                                                                                                          |
| `onNavigate(event)`            | Runs only for client-side navigations (not modified clicks, not external links); `event.preventDefault()` cancels                                                                                                                                                                                                                                                                                   |
| `useRouter()`                  | From `next/navigation`. `push`/`replace(href, { scroll, transitionTypes })`, `refresh()`, `prefetch()`, `back()`, `forward()`. No `router.events`, `pathname` or `query`                                                                                                                                                                                                                            |
| `usePathname()`, `useParams()` | Client hooks; they re-render on navigation                                                                                                                                                                                                                                                                                                                                                          |
| `useSearchParams()`            | Read-only. On a prerendered route it must sit under `<Suspense>` or the build fails; on dynamic routes (ours) it also works without. `window.history.pushState`/`replaceState` are integrated with it: use them for gallery filters and the lightbox, no server round trip                                                                                                                          |
| `useLinkStatus()`              | From `next/link`; `{ pending }`; only inside a descendant of the `<Link>`; skipped when the route was prefetched                                                                                                                                                                                                                                                                                    |
| `layout.tsx`                   | Persists; never re-renders on navigation; state is kept                                                                                                                                                                                                                                                                                                                                             |
| `template.tsx`                 | Re-mounted when its own segment changes (state reset, effects re-run, DOM recreated); search-param changes do not remount it. Nesting: layout, template, error, loading, not-found, page                                                                                                                                                                                                            |

- 16 no longer overrides `scroll-behavior: smooth` during navigation. If the CSS sets it, add `data-scroll-behavior="smooth"` to `<html>` to get the instant jump to the top back.
- Without Cache Components a page you leave is unmounted and a page you return to is mounted again **[v]** (no `<Activity>`): cinema components must clean up in effects and may not assume kept state.
- Dev runs every effect twice (Strict Mode) **[v]**: signals must be idempotent.

**View transitions.** Stable in 16.4: `import { ViewTransition, addTransitionType } from 'react'` (React 19.3) works "with no configuration"; navigations are transitions, so `<ViewTransition>` animates them; `<Link transitionTypes>` and `router.push(href, { transitionTypes })` exist since 16.2. Browser support is the limit (Chromium 125+, recent Safari and Firefox; otherwise no animation). A shared-element morph only pairs when the destination renders in the same commit as the navigation (prefetched, no `loading.tsx`). Put `<ViewTransition>` in pages, not layouts; add `::view-transition { pointer-events: none }` and a reduced-motion rule. Experimental or Cache-Components-only, not for us: `instrumentationClientRouterTransitionEvents`, `staleTimes`, `useOffline`, Partial Prefetching, and the `instant`, `prefetch`, `ensureStatic` segment exports.

**The doorway overlay: knowing that the new route has committed and painted.** There is no "navigation finished" event. `onRouterTransitionStart` in `instrumentation-client.ts` reports starts only. Measured **[v]** with a destination that takes 1.2 s:

| Signal                                                                      | Destination without `loading.tsx` | Destination with `loading.tsx` or a Suspense fallback |
| --------------------------------------------------------------------------- | --------------------------------- | ----------------------------------------------------- |
| `usePathname()` changes (effect in a root-layout client component)          | Same commit as the page content   | **1.2 s early**: fires when the fallback commits      |
| `useTransition` around `router.push`: `isPending` turns false               | Same commit as the page content   | **1.2 s early**, same reason                          |
| Effect of a client component rendered inside the destination page's content | Same commit as the page content   | Fires when the real content commits                   |

A `useTransition` hook only reports the end if its component survives the navigation: it must live in the root layout, not on the page being left **[v]**.

Reliable recipe:

1. `DoorLink` renders a real `<Link href prefetch>` (works without JavaScript and with modified clicks) and starts the overlay in `onNavigate`.
2. The destination page renders a marker at the end of its content. Its effect means "committed"; two animation frames later the browser has painted. Wait for the hero's `img.decode()` as well if the dissolve needs the pixels.
3. No `loading.tsx` on `/stay/[slug]`: it would let the URL change before the room exists.
4. Keep the time limit and the pathname effect as fallbacks, and render the marker in `not-found.tsx` and `error.tsx` too, or a bad slug leaves the overlay waiting for its timeout.

```tsx
'use client';

import { useEffect } from 'react';

export function RouteReady({ onPainted }: { onPainted: () => void }) {
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(onPainted);
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [onPainted]);
  return null;
}
```

## 9. Errors and states

Docs: `01-getting-started/10-error-handling.md`, `03-api-reference/03-file-conventions/error.md`, `not-found.md`, `loading.md`, `forbidden.md`, `04-functions/not-found.md`, `unauthorized.md`, `catchError.md`, `unstable_rethrow.md`, `05-config/01-next-config-js/authInterrupts.md`.

```tsx
'use client';

// Do not name this component `Error`: it would shadow the global used by `instanceof`.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error && 'digest' in error ? String(error.digest) : null;
  return (
    <main>
      <h1>Something went wrong on our side</h1>
      {digest ? <p>Reference: {digest}</p> : null}
      <button type="button" onClick={() => retry()}>
        Try again
      </button>
    </main>
  );
}
```

- `error.tsx` props are `error: unknown` and **`retry`** (stable since 16.3: refetches and re-renders the segment). `reset` still exists (clears the boundary without refetching) **[v]**; prefer `retry`. It must be a client component. In production a server error arrives with a generic message and a `digest`.
- `error.tsx` does not catch errors of the layout or template in its own segment. Root-layout failures need `src/app/global-error.tsx`: a client component that renders its own `<html>` and `<body>`, cannot export `metadata` (use a `<title>` element) and gets none of the root layout, so it must import its own CSS.
- `not-found.tsx` renders for `notFound()`; the root one also answers every unmatched URL (**[v]** status 404). It takes no props and may export `metadata`. The status is 404 only if `notFound()` runs before streaming starts (no `loading.tsx` or Suspense fallback rendered above it); afterwards it is a 200 with `noindex`. `global-not-found.tsx` is experimental and not needed with a single root layout.
- `loading.tsx` wraps the page (not its layout) in `<Suspense>` and is what lets a dynamic route be prefetched and shown instantly. Costs: the response starts streaming (status fixed at 200) and the URL changes before the content exists (section 8). Our public pages wait on nothing: do not add it there. It suits slow dashboard lists.
- `forbidden()`, `unauthorized()`, `forbidden.tsx`, `unauthorized.tsx` are **experimental** and throw unless `experimental.authInterrupts: true` is set. It is not set here: use `redirect('/admin/login')` and `notFound()`.
- `catchError` from `next/error` (stable since 16.3) builds a component-level error boundary with the same `retry`.
- `redirect()`, `notFound()` and request-time APIs work by throwing. A `try/catch` around them breaks them; call `unstable_rethrow(error)` first in the `catch`, or keep them outside.

## 10. Route Handlers

Docs: `01-getting-started/15-route-handlers.md`, `03-api-reference/03-file-conventions/route.md`, `04-functions/next-request.md`.

```ts
// src/app/api/health/route.ts
import type { NextRequest } from 'next/server';

export async function GET(request: NextRequest) {
  const verbose = request.nextUrl.searchParams.get('verbose') === '1';
  return Response.json(
    { ok: true, verbose },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  );
}
```

- `GET` handlers are **not cached** by default (changed in 15). Opt in with `export const dynamic = 'force-static'`. Other methods are never cached.
- Second argument: `context: RouteContext<'/api/items/[id]'>`; `context.params` is a Promise.
- Read the request with `request.nextUrl`, `await request.json()`, `await request.formData()`, `request.headers`, or `await cookies()`/`await headers()`. `NextRequest` has no `ip` or `geo` (removed in 15): read `x-forwarded-for`.
- A `route.ts` cannot share a segment with a `page.tsx`. Missing methods answer 405; `OPTIONS` is generated.
- No origin check here (that is a Server Action feature): never mutate in `GET`, and check `Origin` yourself in a `POST` handler. `redirect()`, `notFound()`, `revalidatePath()` and `after()` work; `refresh()` and `updateTag()` do not.
- The proxy runs for `/api/*` (our matcher does not exclude it), so API responses carry the CSP header too. Harmless.

## 11. Route segment config

Docs: `03-api-reference/03-file-conventions/02-route-segment-config/` (index and one file per option), `02-guides/caching-without-cache-components.md`.

| Export                                                                   | In this project (Cache Components off)                            | With Cache Components |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------- | --------------------- |
| `dynamic` (`'auto'`, `'force-dynamic'`, `'error'`, `'force-static'`)     | Valid                                                             | Removed               |
| `revalidate` (`false`, `0`, a literal number; `60 * 10` is not accepted) | Valid                                                             | Removed               |
| `fetchCache`                                                             | Valid, advanced                                                   | Removed               |
| `dynamicParams`                                                          | Valid                                                             | Removed               |
| `runtime`                                                                | Only `'nodejs'` (the default). `'edge'` is deprecated             | Must be deleted       |
| `preferredRegion`                                                        | Deprecated                                                        | Deprecated            |
| `maxDuration`                                                            | Valid (also bounds Server Actions on that page and `after()`)     | Valid                 |
| `experimental_ppr`                                                       | Removed in 16                                                     | Removed               |
| `ensureStatic`, `instant`, `prefetch`                                    | Cache Components only (`ensureStatic` fails the build without it) | New                   |

For us: public pages need no segment config (the root layout makes them dynamic). Dashboard pages are dynamic through `cookies()`. The only export with a use here is `dynamic = 'force-static'` on a `GET` handler that should be cached.

## 12. Tooling

Docs: `02-guides/upgrading/version-16.md`, `03-api-reference/06-cli/next.md`, `05-config/03-eslint.md`, `05-config/02-typescript.md`, `05-config/01-next-config-js/` (`turbopack.md`, `distDir.md`, `allowedDevOrigins.md`, `agentRules.md`), `02-guides/environment-variables.md`, `02-guides/building.md`, `02-guides/instrumentation.md`.

- **Lint**: `next lint` is gone, `next build` no longer lints, and the `eslint` key in next.config was removed. Run the ESLint CLI with a flat config that spreads `eslint-config-next/core-web-vitals` and `eslint-config-next/typescript` (ours does). Supported: ESLint 9 and 10.
- **Types**: `next typegen` writes route types to `<distDir>/types` without building and rewrites `next-env.d.ts` (git-ignored, never edit; it points at the dist folder of whoever ran last). With `NEXT_DIST_DIR=.next-x` the types land in `.next-x/types`, which must be listed in `tsconfig.json` `include`. `next build` type-checks unless `typescript.ignoreBuildErrors` is set.
- **Turbopack** is the default bundler for `next dev` and `next build`. Its options live in the top-level `turbopack` key (not `experimental.turbo`). A custom `webpack()` config makes `next build` fail unless `--webpack` is passed. `turbopack.root` must be an absolute path.
- **Output**: `next dev` writes to `<distDir>/dev`, `next build` to `<distDir>`; a lock file stops two instances sharing a folder. The build table no longer prints sizes or "First Load JS"; symbols are `○` static, `●` SSG, `ƒ` dynamic.
- **Dev origin** **[v]**: the dev server blocks its own dev resources for hosts other than `localhost`. Opened at `http://127.0.0.1:PORT`, the HMR socket is refused and the page **never hydrates**. Use `http://localhost:PORT` in browsers and Playwright, or list the host in `allowedDevOrigins` (`'127.0.0.*'` worked). A phone on the LAN needs the PC's address there.
- `next dev` creates and maintains an `AGENTS.md` in the project folder when it detects a coding agent **[v]**: commit it, or set `agentRules: false`.
- **Environment variables**: lookup order is `process.env`, `.env.$(NODE_ENV).local`, `.env.local` (skipped when `NODE_ENV=test`), `.env.$(NODE_ENV)`, `.env`. Files live in the project root, not `src/`. `NEXT_PUBLIC_*` is **inlined at build time** into client _and_ server code (only literal `process.env.NEXT_PUBLIC_X` references; `process.env[name]` is not inlined): `NEXT_PUBLIC_SITE_URL` must be right when `npm run build` runs, later changes do nothing. Other variables are read at request time on dynamic routes. `serverRuntimeConfig`/`publicRuntimeConfig` were removed.
- **Instrumentation**: `src/instrumentation.ts` exports `register()` (runs once per server start; import side-effect modules inside it) and optionally `onRequestError(error, request, context)`. `src/instrumentation-client.ts` runs before hydration and may export `onRouterTransitionStart(url, type)`.
- **next.config.ts**: `process.argv.includes('dev')` is false while the dev server loads it (use `NODE_ENV` or the `phase` argument). `next.config.cts` is not supported. Changing the file restarts `next dev`.
- Requirements: Node 20.9+, TypeScript 5.1+. Browsers: Chrome/Edge/Firefox 111+, Safari 16.4+.
- Not installed, do not enable: `reactCompiler: true` (needs `babel-plugin-react-compiler`), `@next/playwright`, `@next/third-parties`.

## 13. Authentication structure for the dashboard

Docs: `02-guides/authentication.md` (Session Management, Authorization), `02-guides/data-security.md`.

| Guide's layer     | What it says                                                                                                                                                                                                                               | Here                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| Session           | Stateless signed cookie (jose is one of the two libraries named); module starts with `import 'server-only'`; cookie `httpOnly`, `secure`, `sameSite: 'lax'`, `expires`, `path`. Set and delete it only in Server Actions or Route Handlers | `src/lib/auth` session module; cookie `sh_session`                          |
| Data Access Layer | One `verifySession()` wrapped in React `cache()`: reads the cookie, verifies, `redirect('/login')` if invalid, returns the minimum (id, role). Data functions call it first                                                                | `requireAdmin()`, which also re-reads the user (the guide's "secure check") |
| DTO               | Return only the fields the UI needs; never pass whole rows to client components. Action return values are serialised to the browser too                                                                                                    | Shape rows in `src/lib/booking` before they reach components                |
| Proxy             | Optional and **optimistic only**: read the cookie, no database; "should not be your only line of defense"                                                                                                                                  | The cookie-presence redirect in `src/proxy.ts`                              |

Where the guide puts the checks:

- **Every page** (or the data function it calls) under `/admin`, **every Server Action**, **every Route Handler**. A page-level check does not cover the actions defined in or used by that page.
- **Not only the layout.** Layouts do not re-render on navigation, and a layout does not decide whether its children render: nested segments still run and appear in the RSC payload. A layout may call `requireAdmin()` for its own chrome; pages still call it themselves. Do not `return null` from a layout as a guard.
- React `cache()` de-duplicates within one render pass only. In Server Actions and Route Handlers it does nothing: every call runs (fine, but do not count on memoisation there).
- `requireAdmin()` redirects by throwing: never wrap it in `try/catch`.
- Sign-out is a Server Action behind a `<form>` (POST), not a link. Mutations never happen during render or in `GET`.
- The proxy sends `?next=` to the login page. The login action must accept it only if it starts with `/admin` and not with `//`; `router.push` and `redirect` follow whatever they are given.
- Client components cannot import the auth module (`server-only`). Pass the few fields they need as props.

## 14. Testing

Docs: `02-guides/testing/index.md`, `vitest.md`, `playwright.md`, `03-api-reference/03-file-conventions/proxy.md` (unit testing).

- **Vitest guide**: `@vitejs/plugin-react`, `jsdom`, Testing Library and `vite-tsconfig-paths`; it covers **synchronous** Server Components and Client Components. "Vitest currently does not support `async` Server Components": test those end to end. Anything that calls `headers()`, `cookies()` or `redirect()` throws outside a request: unit-test the logic underneath (`src/lib`), not the page shell. The guide's config uses `environment: 'jsdom'`; our `unit` project runs in `node`, so a component test needs `// @vitest-environment jsdom` at the top of its file.
- **Playwright guide**: "We recommend running your tests against your production code" (`npm run build`, then start, or `webServer`). For this project that is a requirement, because these exist only in a production build: static versus dynamic rendering (section 3), the CSP without `'unsafe-eval'`, link prefetching, final CSS order, and CSS with JavaScript disabled.
- Add one production check per public page: the page hydrates and `securitypolicyviolation` fires zero times.
- Against `next dev` use `http://localhost:PORT`, never `127.0.0.1` (section 12).
- Proxy and config can be unit-tested without a server: `unstable_doesMiddlewareMatch({ config, nextConfig, url, headers })` and `unstable_getResponseFromNextConfig({ url, nextConfig })` from `next/experimental/testing/server` (both ran against our real files **[v]**).
- Forms: test once with `javaScriptEnabled: false`; the form must still submit, show errors and redirect (section 4).
- The docs' `instant()` helper and the Activity notes for hidden pages apply to Cache Components only.

## 15. Things people write from memory that are wrong in this version

| Do not write                                                                                 | Write                                                                                             |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `middleware.ts`, `export function middleware`                                                | `src/proxy.ts`, `export function proxy`                                                           |
| `export const runtime = 'edge'`                                                              | Nothing: Node.js is the only supported runtime, fixed in the proxy                                |
| `params.slug`, `searchParams.q`, `cookies().get()`, `headers().get()`                        | `(await params).slug`, `(await cookies()).get()`                                                  |
| `{ params }: { params: { slug: string } }`                                                   | `PageProps<'/stay/[slug]'>`                                                                       |
| `error.tsx` with `({ error, reset }: { error: Error; reset: () => void })`                   | `({ error, retry }: { error: unknown; retry: () => void })`                                       |
| `useFormState` from `react-dom`                                                              | `useActionState` from `react`                                                                     |
| `revalidateTag('x')`                                                                         | `revalidateTag('x', 'max')`, or `updateTag('x')` in an action                                     |
| `unstable_noStore()`                                                                         | `await connection()`                                                                              |
| `'use cache'`, `cacheLife`, `experimental.ppr`, `experimental_ppr`, `experimental.dynamicIO` | Nothing: Cache Components is off here; the last three no longer exist                             |
| "Pages without data are static, good"                                                        | Here a static page is a bug: its scripts lack the nonce (section 3)                               |
| "`<Link>` prefetches every page"                                                             | Dynamic pages are not prefetched unless `prefetch={true}` or a `loading.tsx` exists; never in dev |
| `router.events`, `import { useRouter } from 'next/router'`                                   | `next/navigation` hooks; an effect on `usePathname()`                                             |
| `next lint`, `eslint: {}` in next.config                                                     | `eslint .`                                                                                        |
| `experimental.turbo`, `next dev --turbo`                                                     | Top-level `turbopack`; Turbopack is already the default                                           |
| `experimental.serverComponentsExternalPackages`                                              | `serverExternalPackages`                                                                          |
| `serverActions: { allowedOrigins }` at the top level                                         | `experimental: { serverActions: { ... } }`                                                        |
| `metadata.themeColor`, `metadata.viewport`                                                   | `export const viewport: Viewport`                                                                 |
| `GET` route handlers are cached                                                              | They are dynamic unless `dynamic = 'force-static'`                                                |
| `request.ip`, `request.geo`                                                                  | `request.headers.get('x-forwarded-for')`                                                          |
| `unstable_doesProxyMatch` (as printed in the docs)                                           | `unstable_doesMiddlewareMatch`                                                                    |
| `forbidden()` / `unauthorized()`                                                             | `redirect()` / `notFound()` (the flag `experimental.authInterrupts` is off)                       |
| `images.domains`, `next/legacy/image`, `publicRuntimeConfig`                                 | `images.remotePatterns`, `next/image`, environment variables                                      |
| `<a href="/stay">` for an internal page                                                      | `<Link href="/stay">`                                                                             |
| `http://127.0.0.1:3000` against `next dev`                                                   | `http://localhost:3000`                                                                           |
| `scroll-behavior: smooth` and expecting instant route changes                                | Add `data-scroll-behavior="smooth"` to `<html>`                                                   |
| A parallel-route slot without `default.tsx`                                                  | Add `default.tsx` (the build fails without it in 16)                                              |

## 16. `src/proxy.ts` and `next.config.ts` checked against the docs

**`next.config.ts`**: every key is valid and current in 16.4: `distDir`, `poweredByHeader`, `turbopack.root`, `reactStrictMode` (already the App Router default, harmless), `serverExternalPackages`, `headers()`. Nothing is deprecated. `unstable_getResponseFromNextConfig` **[v]** confirms the three header rules match as intended (`/(admin|api)/:path*` matches `/admin` and `/api/health`, not `/administrator`). `turbopack.root: process.cwd()` is absolute as the docs require, and correct as long as every command runs from the project folder (all npm scripts do).

Changes to request from the orchestrator (nobody else edits these files):

1. **`src/proxy.ts`: send `upgrade-insecure-requests` only when the request arrived over HTTPS**, not whenever `NODE_ENV` is production. **[v]** in Chromium, a page served over plain HTTP from a non-loopback host (a phone opening `http://192.168.x.x:3000` during `npm run start:local`) has every script and stylesheet request rewritten to `https://` and loses all of them. `localhost` and `127.0.0.1` are exempt, which is why it goes unnoticed on the PC.
2. **`next.config.ts`: add `X-Robots-Tag: noindex, nofollow` for `/admin/:path*`**. Today only the proxy sets it, and the proxy is skipped for prefetch requests.
3. **`next.config.ts`: add `allowedDevOrigins`** for the hosts used to open `next dev` other than `localhost` (at least `127.0.0.1`; the LAN address for phone testing). Hostnames only, no scheme or port.
4. `src/proxy.ts`, optional: redirect to the login page only for `GET`/`HEAD`. A Server Action POST without the cookie now gets a 307 that replays the POST against `/admin/login`; letting it through ends in the action's own `requireAdmin()`.
5. `src/proxy.ts`, optional: add `opengraph-image|twitter-image` to the matcher's exclusions if those become generated routes.
6. `next.config.ts`, optional: `agentRules: false` if the generated `AGENTS.md` is unwanted; `htmlLimitedBots: /.*/` if metadata must always be in `<head>`.
7. Deployment note for the docs owner: `NEXT_PUBLIC_SITE_URL` is frozen into the build (sitemap, robots, canonical links, emails that use `siteUrl()`). Set it before `npm run build`.

// Reading a list page's address. Lists are filtered and paged through the URL
// (`?status=new&q=rao&page=2`), so a filtered view can be bookmarked, shared and
// reached again with the Back button. Everything in a URL is typed by a
// stranger: these helpers return a clean value or nothing, never an error.
//
// Pure: no request, no database.

import { isValidDate, type CalendarDate } from '@/lib/dates';

/** What a page receives as `await searchParams`. */
export type SearchParams = Record<string, string | string[] | undefined>;

/** The props of a list page: `export default async function Page({ searchParams }: ListPageProps)`. */
export interface ListPageProps {
  searchParams: Promise<SearchParams>;
}

/** The props of a page in a folder named `[id]`: one record, by its id. */
export interface RecordPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The first value of a parameter, trimmed; undefined when it is absent or empty. */
export function firstParam(searchParams: SearchParams, name: string): string | undefined {
  const raw = searchParams[name];
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  return value ? value : undefined;
}

/** Every value of a parameter that may repeat (`?status=new&status=contacted`). */
export function allParams(searchParams: SearchParams, name: string): string[] {
  const raw = searchParams[name];
  const list = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
  return list.map((value) => value.trim()).filter((value) => value !== '');
}

/** Free text for a search box, cut to `max` characters and cleared of control characters. */
export function textFilter(
  searchParams: SearchParams,
  name: string,
  max = 100,
): string | undefined {
  const value = firstParam(searchParams, name)
    ?.replace(/\p{Cc}/gu, ' ')
    .trim();
  return value ? value.slice(0, max) : undefined;
}

/** One of a fixed set of values, or undefined for anything else. */
export function choiceFilter<const Value extends string>(
  searchParams: SearchParams,
  name: string,
  allowed: readonly Value[],
): Value | undefined {
  const value = firstParam(searchParams, name);
  return allowed.find((candidate) => candidate === value);
}

/** Several of a fixed set of values, in the order of `allowed`, without repeats. */
export function choicesFilter<const Value extends string>(
  searchParams: SearchParams,
  name: string,
  allowed: readonly Value[],
): Value[] {
  const wanted = new Set(allParams(searchParams, name));
  return allowed.filter((candidate) => wanted.has(candidate));
}

/** A real calendar day ('YYYY-MM-DD'), or undefined. */
export function dateFilter(searchParams: SearchParams, name: string): CalendarDate | undefined {
  const value = firstParam(searchParams, name);
  return isValidDate(value) ? value : undefined;
}

/** A record id, lower-cased, or undefined for anything that is not one. */
export function idFilter(searchParams: SearchParams, name: string): string | undefined {
  const value = firstParam(searchParams, name);
  return value && UUID.test(value) ? value.toLowerCase() : undefined;
}

/** True for `1`, `true`, `yes` and `on`: a ticked box in a filter form. */
export function flagFilter(searchParams: SearchParams, name: string): boolean {
  const value = firstParam(searchParams, name)?.toLowerCase();
  return value === '1' || value === 'true' || value === 'yes' || value === 'on';
}

// ---------------------------------------------------------------------------
// Paging
// ---------------------------------------------------------------------------

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;
/** Nobody pages this far by hand; a larger number in the URL is a mistake or a probe. */
export const MAX_PAGE = 10_000;

export interface PageOptions {
  /** Rows per page when the URL does not say. 25 unless given. */
  defaultSize?: number;
  /** The most rows a URL may ask for. 100 unless given (the booking core's own limit). */
  maxSize?: number;
  /** Parameter names, when a page holds two lists. */
  pageParam?: string;
  sizeParam?: string;
}

export interface PageRequestFromUrl {
  /** 1-based. */
  page: number;
  pageSize: number;
}

function wholeNumberParam(searchParams: SearchParams, name: string): number | undefined {
  const value = firstParam(searchParams, name);
  if (!value || !/^\d{1,9}$/.test(value)) return undefined;
  return Number(value);
}

/**
 * `page` and `size` from the URL with limits applied: a missing, negative or
 * nonsense value falls back to the first page and the default size. Pass the
 * result straight to a list function of the booking core.
 */
export function parsePagination(
  searchParams: SearchParams,
  options: PageOptions = {},
): PageRequestFromUrl {
  const maxSize = Math.min(Math.max(1, options.maxSize ?? MAX_PAGE_SIZE), MAX_PAGE_SIZE);
  const defaultSize = Math.min(Math.max(1, options.defaultSize ?? DEFAULT_PAGE_SIZE), maxSize);
  const rawPage = wholeNumberParam(searchParams, options.pageParam ?? 'page');
  const rawSize = wholeNumberParam(searchParams, options.sizeParam ?? 'size');
  return {
    page: rawPage === undefined || rawPage < 1 ? 1 : Math.min(rawPage, MAX_PAGE),
    pageSize: rawSize === undefined || rawSize < 1 ? defaultSize : Math.min(rawSize, maxSize),
  };
}

// ---------------------------------------------------------------------------
// Building addresses
// ---------------------------------------------------------------------------

export type QueryValue = string | number | boolean | null | undefined | readonly string[];

/**
 * A path with a query string. Empty, null, undefined and false values are left
 * out, so the address of an unfiltered list stays clean; an array repeats the
 * parameter.
 */
export function hrefWithQuery(pathname: string, query: Record<string, QueryValue>): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value === null || value === undefined || value === false || value === '') continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== '') params.append(name, item);
      }
    } else {
      params.set(name, value === true ? '1' : String(value));
    }
  }
  const text = params.toString();
  return text ? `${pathname}?${text}` : pathname;
}

/**
 * Makes the `hrefFor` of `Pagination`: the current filters with another page
 * number. Page 1 is written without `page`, so the first page has one address.
 *
 *   <Pagination page={list.page} pageCount={list.pageCount}
 *     hrefFor={pageHrefBuilder('/admin/enquiries', { status, q })} />
 */
export function pageHrefBuilder(
  pathname: string,
  filters: Record<string, QueryValue>,
  pageParam = 'page',
): (page: number) => string {
  return (page) =>
    hrefWithQuery(pathname, { ...filters, [pageParam]: page > 1 ? page : undefined });
}

/** "Showing 26 to 50 of 132", "Showing all 7", "Nothing to show". */
export function describePage(list: {
  total: number;
  page: number;
  pageSize: number;
  items: readonly unknown[];
}): string {
  if (list.total === 0 || list.items.length === 0) return 'Nothing to show';
  if (list.total <= list.items.length) return `Showing all ${list.total}`;
  const first = (list.page - 1) * list.pageSize + 1;
  const last = first + list.items.length - 1;
  return `Showing ${first} to ${last} of ${list.total}`;
}

/** How many of the given filter values are switched on, for "3 filters" beside a Clear link. */
export function countActiveFilters(filters: Record<string, QueryValue>): number {
  let count = 0;
  for (const value of Object.values(filters)) {
    if (value === null || value === undefined || value === false || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    count += 1;
  }
  return count;
}

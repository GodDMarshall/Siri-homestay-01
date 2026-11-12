// Reading a posted form. Two views of the same FormData:
//
//   * `formDataToObject` builds the object a Zod schema validates. A dotted
//     field name becomes a nested object (`guest.phone` is `{ guest: { phone } }`)
//     so that the path of a Zod issue is the name of the field it belongs to.
//   * `formValuesForRefill` keeps what was typed, flat, to show a refused form
//     again exactly as it was. Passwords are never kept.
//
// Pure: no request, no database.

import type { FormValues } from './form-state';

/** A posted form never legitimately has more fields than this. */
const MAX_FIELDS = 400;
/** Longest value echoed back into a re-rendered form. */
const MAX_REFILL_LENGTH = 6000;
/** Names that would reach into an object's prototype if used as a key. */
const UNSAFE_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor']);
/** Field names React adds to a form that posts to a Server Action. */
const FRAMEWORK_PREFIX = '$ACTION';

/** Fields whose value must never travel back to the browser. */
const SECRET_NAME = /pass(word|phrase)|secret|token/i;

function isUsableName(name: string): boolean {
  if (name === '' || name.length > 120 || name.startsWith(FRAMEWORK_PREFIX)) return false;
  return name.split('.').every((segment) => segment !== '' && !UNSAFE_SEGMENTS.has(segment));
}

/** The text fields of a form, in order. Files and the framework's own fields are left out. */
export function formEntries(formData: FormData): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  for (const [name, value] of formData.entries()) {
    if (typeof value !== 'string' || !isUsableName(name)) continue;
    entries.push([name, value]);
    if (entries.length >= MAX_FIELDS) break;
  }
  return entries;
}

type Tree = { [key: string]: Tree | string | string[] };

function isTree(value: Tree | string | string[] | undefined): value is Tree {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The form as an object for a Zod schema. A name that appears once gives a
 * string, a name that repeats gives an array of strings, a dotted name gives a
 * nested object. A field that was not posted is simply absent.
 */
export function formDataToObject(formData: FormData): Record<string, unknown> {
  const root: Tree = Object.create(null) as Tree;
  for (const [name, value] of formEntries(formData)) {
    const path = name.split('.');
    const last = path.pop();
    if (last === undefined) continue;
    let node = root;
    let blocked = false;
    for (const segment of path) {
      const next = node[segment];
      if (next === undefined) {
        const child = Object.create(null) as Tree;
        node[segment] = child;
        node = child;
      } else if (isTree(next)) {
        node = next;
      } else {
        // `guest` was posted both as a value and as a group: keep the first.
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    const existing = node[last];
    if (existing === undefined) node[last] = value;
    else if (typeof existing === 'string') node[last] = [existing, value];
    else if (Array.isArray(existing)) existing.push(value);
  }
  return root;
}

/**
 * What was typed, by field name, for filling a refused form in again. Fields
 * whose name looks like a password, and any named in `sensitive`, are dropped.
 */
export function formValuesForRefill(
  formData: FormData,
  sensitive: readonly string[] = [],
): FormValues {
  const values: FormValues = {};
  for (const [name, raw] of formEntries(formData)) {
    if (SECRET_NAME.test(name) || sensitive.includes(name)) continue;
    const value = raw.length > MAX_REFILL_LENGTH ? raw.slice(0, MAX_REFILL_LENGTH) : raw;
    const existing = values[name];
    if (existing === undefined) values[name] = value;
    else if (Array.isArray(existing)) existing.push(value);
    else values[name] = [existing, value];
  }
  return values;
}

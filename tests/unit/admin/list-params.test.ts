import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE,
  MAX_PAGE_SIZE,
  allParams,
  choiceFilter,
  choicesFilter,
  countActiveFilters,
  dateFilter,
  describePage,
  firstParam,
  flagFilter,
  hrefWithQuery,
  idFilter,
  pageHrefBuilder,
  parsePagination,
  textFilter,
} from '@/lib/admin/list-params';

const ID = '0B0F3B52-9A59-4D0E-8C0B-0D6B1B6B3A01';

describe('reading parameters', () => {
  it('takes the first value, trimmed, and treats empty as absent', () => {
    expect(firstParam({ q: '  rao ' }, 'q')).toBe('rao');
    expect(firstParam({ q: ['first', 'second'] }, 'q')).toBe('first');
    expect(firstParam({ q: '   ' }, 'q')).toBeUndefined();
    expect(firstParam({}, 'q')).toBeUndefined();
    expect(allParams({ s: ['a', ' ', 'b '] }, 's')).toEqual(['a', 'b']);
    expect(allParams({ s: 'a' }, 's')).toEqual(['a']);
    expect(allParams({}, 's')).toEqual([]);
  });

  it('text: cut to length, control characters removed', () => {
    expect(textFilter({ q: 'x'.repeat(300) }, 'q')).toHaveLength(100);
    expect(textFilter({ q: 'a\u0000b\nc' }, 'q')).toBe('a b c');
    expect(textFilter({ q: '\n\t' }, 'q')).toBeUndefined();
    expect(textFilter({ q: 'short' }, 'q', 3)).toBe('sho');
  });

  it('choice: only a value that is offered', () => {
    const statuses = ['new', 'contacted', 'closed'] as const;
    expect(choiceFilter({ status: 'contacted' }, 'status', statuses)).toBe('contacted');
    expect(choiceFilter({ status: 'NEW' }, 'status', statuses)).toBeUndefined();
    expect(choiceFilter({ status: "new' or 1=1" }, 'status', statuses)).toBeUndefined();
    expect(choiceFilter({}, 'status', statuses)).toBeUndefined();
    expect(
      choicesFilter({ status: ['closed', 'bogus', 'new', 'new'] }, 'status', statuses),
    ).toEqual(['new', 'closed']);
  });

  it('date, id and flag: a clean value or nothing', () => {
    expect(dateFilter({ from: '2027-02-14' }, 'from')).toBe('2027-02-14');
    expect(dateFilter({ from: '2027-02-30' }, 'from')).toBeUndefined();
    expect(dateFilter({ from: 'yesterday' }, 'from')).toBeUndefined();
    expect(idFilter({ guest: ID }, 'guest')).toBe(ID.toLowerCase());
    expect(idFilter({ guest: '42' }, 'guest')).toBeUndefined();
    expect(flagFilter({ all: 'on' }, 'all')).toBe(true);
    expect(flagFilter({ all: '1' }, 'all')).toBe(true);
    expect(flagFilter({ all: 'no' }, 'all')).toBe(false);
    expect(flagFilter({}, 'all')).toBe(false);
  });
});

describe('parsePagination', () => {
  it('defaults to the first page of 25', () => {
    expect(parsePagination({})).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE });
  });

  it('reads page and size', () => {
    expect(parsePagination({ page: '3', size: '50' })).toEqual({ page: 3, pageSize: 50 });
    expect(parsePagination({ page: ['2', '9'] })).toEqual({ page: 2, pageSize: 25 });
  });

  it('falls back on nonsense and applies the limits', () => {
    for (const page of ['0', '-1', '1.5', 'abc', '', '1e3', ' ', '９']) {
      expect(parsePagination({ page }).page, page).toBe(1);
    }
    expect(parsePagination({ page: '999999999' }).page).toBe(MAX_PAGE);
    expect(parsePagination({ page: '99999999999999999999' }).page).toBe(1);
    expect(parsePagination({ size: '100000' }).pageSize).toBe(MAX_PAGE_SIZE);
    expect(parsePagination({ size: '0' }).pageSize).toBe(DEFAULT_PAGE_SIZE);
    expect(parsePagination({ size: 'all' }).pageSize).toBe(DEFAULT_PAGE_SIZE);
  });

  it('honours a page’s own default and maximum, never above the booking core’s limit', () => {
    expect(parsePagination({}, { defaultSize: 10 })).toEqual({ page: 1, pageSize: 10 });
    expect(parsePagination({ size: '80' }, { maxSize: 50 }).pageSize).toBe(50);
    expect(parsePagination({ size: '500' }, { maxSize: 500 }).pageSize).toBe(MAX_PAGE_SIZE);
    expect(parsePagination({}, { defaultSize: 60, maxSize: 40 }).pageSize).toBe(40);
  });

  it('can read a second list on the same page', () => {
    expect(
      parsePagination(
        { page: '4', hpage: '2', hsize: '5' },
        { pageParam: 'hpage', sizeParam: 'hsize' },
      ),
    ).toEqual({ page: 2, pageSize: 5 });
  });
});

describe('building addresses', () => {
  it('leaves out what is empty, repeats lists, and encodes values', () => {
    expect(hrefWithQuery('/admin/enquiries', {})).toBe('/admin/enquiries');
    expect(
      hrefWithQuery('/admin/enquiries', {
        status: 'new',
        q: 'rao & co',
        from: undefined,
        to: null,
        empty: '',
        off: false,
        on: true,
        page: 2,
        tag: ['a', 'b'],
      }),
    ).toBe('/admin/enquiries?status=new&q=rao+%26+co&on=1&page=2&tag=a&tag=b');
  });

  it('page links keep the filters and give the first page one address', () => {
    const hrefFor = pageHrefBuilder('/admin/reservations', { status: 'confirmed', q: undefined });
    expect(hrefFor(1)).toBe('/admin/reservations?status=confirmed');
    expect(hrefFor(3)).toBe('/admin/reservations?status=confirmed&page=3');
    expect(pageHrefBuilder('/admin/audit', {}, 'hpage')(2)).toBe('/admin/audit?hpage=2');
  });

  it('describes where in the list a page is', () => {
    const items = (count: number) => Array.from({ length: count }, () => 0);
    expect(describePage({ total: 0, page: 1, pageSize: 25, items: [] })).toBe('Nothing to show');
    expect(describePage({ total: 7, page: 1, pageSize: 25, items: items(7) })).toBe(
      'Showing all 7',
    );
    expect(describePage({ total: 132, page: 2, pageSize: 25, items: items(25) })).toBe(
      'Showing 26 to 50 of 132',
    );
    expect(describePage({ total: 132, page: 6, pageSize: 25, items: items(7) })).toBe(
      'Showing 126 to 132 of 132',
    );
    expect(describePage({ total: 132, page: 9, pageSize: 25, items: [] })).toBe('Nothing to show');
  });

  it('counts the filters that are on', () => {
    expect(
      countActiveFilters({ a: 'x', b: '', c: undefined, d: null, e: false, f: [], g: ['y'], h: 0 }),
    ).toBe(3);
  });
});

import { MoveHorizontal } from 'lucide-react';
import type { ReactNode } from 'react';
import { Pagination } from '@/components/ui/pagination';
import { Table, type TableColumn } from '@/components/ui/table';
import { describePage } from '@/lib/admin/list-params';

/** One page of a list, as the booking core returns it (`Page<Row>`). */
export interface ListPage<Row> {
  items: readonly Row[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export interface ListTableProps<Row> {
  /** Says what the table lists; read by screen readers, hidden when a heading above already says it. */
  caption: string;
  captionHidden?: boolean;
  columns: ReadonlyArray<TableColumn<Row>>;
  rowKey: (row: Row) => string;
  /** A page from the booking core. Give this or `rows`. */
  list?: ListPage<Row>;
  /** Every row of a short list that is not paged. */
  rows?: readonly Row[];
  /** Builds the address of another page, keeping the filters: `pageHrefBuilder(path, filters)`. */
  hrefFor?: (page: number) => string;
  /** What to show instead of the table when there are no rows: an `EmptyState`. */
  empty: ReactNode;
  /**
   * How the table fits a phone. `cards` (default): each row becomes a card and
   * each cell a labelled line. `scroll`: the table keeps its columns and scrolls
   * sideways, for grids whose columns must stay side by side.
   */
  narrow?: 'cards' | 'scroll';
  /** Hide the "Showing 26 to 50 of 132" line. */
  hideCount?: boolean;
  className?: string;
}

/**
 * The dashboard's list pattern: the count, the table, and the links to other
 * pages. Give the column that names each row `rowHeader: true`, and put the link
 * to the record in that cell.
 */
export function ListTable<Row>({
  caption,
  captionHidden = true,
  columns,
  rowKey,
  list,
  rows,
  hrefFor,
  empty,
  narrow = 'cards',
  hideCount = false,
  className,
}: ListTableProps<Row>) {
  const items = list ? list.items : (rows ?? []);
  if (items.length === 0) return <div className={className}>{empty}</div>;

  return (
    <div className={className}>
      {list && !hideCount ? (
        <p className="mb-3 text-sm text-ink-muted" data-list-count>
          {describePage(list)}
        </p>
      ) : null}
      {narrow === 'scroll' ? (
        <p className="mb-2 flex items-center gap-2 text-xs text-ink-muted md:hidden">
          <MoveHorizontal className="size-4" aria-hidden="true" />
          Swipe sideways to see every column.
        </p>
      ) : null}
      <Table
        caption={caption}
        captionHidden={captionHidden}
        columns={columns}
        rows={items}
        rowKey={rowKey}
        stack={narrow === 'cards'}
        // A long address or reference breaks inside its cell instead of pushing past the card's edge.
        className="[overflow-wrap:break-word]"
      />
      {list && hrefFor ? (
        <Pagination
          page={list.page}
          pageCount={list.pageCount}
          hrefFor={hrefFor}
          label={`Pages of: ${caption}`}
          className="mt-5"
        />
      ) : null}
    </div>
  );
}

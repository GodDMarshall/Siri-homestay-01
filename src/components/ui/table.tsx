import clsx from 'clsx';
import { useId, type ReactNode } from 'react';

export interface TableColumn<Row> {
  /** Unique within the table. */
  key: string;
  /** Column heading. Also labels the cell when rows are stacked on a phone. */
  header: string;
  cell: (row: Row) => ReactNode;
  /** `end` right-aligns numbers and amounts. */
  align?: 'start' | 'end';
  /** Marks the column whose cell names the row; it is rendered as a row header. */
  rowHeader?: boolean;
}

export interface TableProps<Row> {
  /** Says what the table lists. Always present for screen readers. */
  caption: ReactNode;
  /** Keep the caption for screen readers only, when a visible heading already says it. */
  captionHidden?: boolean;
  columns: ReadonlyArray<TableColumn<Row>>;
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** Turn each row into a card on screens narrower than 768 px. On by default. */
  stack?: boolean;
  className?: string;
}

/**
 * A data table. On phones each row becomes a card and each cell a labelled line.
 * The explicit roles keep the table semantics that some browsers drop once table
 * elements are displayed as blocks.
 */
export function Table<Row>({
  caption,
  captionHidden = false,
  columns,
  rows,
  rowKey,
  stack = true,
  className,
}: TableProps<Row>) {
  const captionId = useId();
  // A table that scrolls sideways must be reachable by keyboard to be scrolled.
  const scrollRegion = stack
    ? {}
    : { role: 'region', tabIndex: 0, 'aria-labelledby': captionId, className: 'ui-table-scroll' };

  return (
    <div {...scrollRegion}>
      <table role="table" className={clsx('ui-table', stack && 'ui-table--stack', className)}>
        <caption id={captionId} className={captionHidden ? 'sr-only' : undefined}>
          {caption}
        </caption>
        <thead role="rowgroup">
          <tr role="row">
            {columns.map((column) => (
              <th
                key={column.key}
                role="columnheader"
                scope="col"
                className={column.align === 'end' ? 'ui-table__cell--end' : undefined}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((row) => (
            <tr key={rowKey(row)} role="row">
              {columns.map((column) => {
                const cellClass = column.align === 'end' ? 'ui-table__cell--end' : undefined;
                const content = (
                  <>
                    <span className="ui-table__label" aria-hidden="true">
                      {column.header}
                    </span>
                    <span>{column.cell(row)}</span>
                  </>
                );
                return column.rowHeader ? (
                  <th key={column.key} role="rowheader" scope="row" className={cellClass}>
                    {content}
                  </th>
                ) : (
                  <td key={column.key} role="cell" className={cellClass}>
                    {content}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

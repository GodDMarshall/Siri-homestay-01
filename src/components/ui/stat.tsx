import clsx from 'clsx';
import type { ComponentProps, ReactNode } from 'react';

export interface StatProps extends Omit<ComponentProps<'div'>, 'children'> {
  /** The fact itself, short: "4.28 acres", "Five". */
  figure: ReactNode;
  /** What the figure counts. */
  label: ReactNode;
  note?: ReactNode;
}

/** One figure with its label. For a row of them use StatGrid, which marks them up as a list. */
export function Stat({ figure, label, note, className, ...rest }: StatProps) {
  return (
    <div {...rest} className={clsx('ui-stat', className)}>
      <p className="ui-stat__figure">{figure}</p>
      <p className="ui-stat__label">{label}</p>
      {note ? <p className="ui-stat__note">{note}</p> : null}
    </div>
  );
}

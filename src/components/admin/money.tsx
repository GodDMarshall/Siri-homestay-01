import clsx from 'clsx';
import { formatMoney } from '@/lib/admin/format';

export interface MoneyProps {
  /** Whole paise. Null or undefined shows `empty`. */
  amountMinor: number | null | undefined;
  /** ISO currency code. Rupees unless given. */
  currency?: string;
  /** What to show when no amount is recorded. */
  empty?: string;
  className?: string;
}

/** An amount in rupees with Indian digit grouping: "Rs 1,20,000". Figures align in columns. */
export function Money({
  amountMinor,
  currency = 'INR',
  empty = 'Not recorded',
  className,
}: MoneyProps) {
  if (amountMinor === null || amountMinor === undefined) {
    return <span className={clsx('text-ink-subtle', className)}>{empty}</span>;
  }
  return (
    <span className={clsx('whitespace-nowrap tabular-nums', className)}>
      {formatMoney(amountMinor, currency)}
    </span>
  );
}

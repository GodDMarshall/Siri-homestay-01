import clsx from 'clsx';
import type { VisibleFeature } from '@/content/rooms';
import styles from './feature-list.module.css';

export interface FeatureListProps {
  /** Things a visitor can see in the photographs, as the content words them. */
  features: readonly VisibleFeature[];
  /** Set the list in two columns where there is room. */
  columns?: boolean;
  className?: string;
}

/** A list of things visible in the photographs. It adds nothing to the content's own words. */
export function FeatureList({ features, columns = false, className }: FeatureListProps) {
  return (
    <ul className={clsx(styles.features, columns && styles.columns, className)} role="list">
      {features.map((feature) => (
        <li key={feature.id} className={styles.feature}>
          <span className={styles.featureLabel}>{feature.label}</span>
          {feature.detail ? <span className={styles.featureDetail}>{feature.detail}</span> : null}
        </li>
      ))}
    </ul>
  );
}

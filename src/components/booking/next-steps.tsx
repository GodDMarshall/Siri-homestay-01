import clsx from 'clsx';
import styles from './booking.module.css';

export interface NextStep {
  title: string;
  text: string;
}

/**
 * How an enquiry becomes a stay, in the order it happens. This describes the
 * process of this website (docs/ARCHITECTURE.md: an enquiry holds no nights and
 * the owner answers it); it promises no time by which the reply comes.
 */
export const STEPS_BEFORE_SENDING: readonly NextStep[] = [
  {
    title: 'You send the form',
    text: 'Your enquiry reaches us at once, and the next page shows a reference for it.',
  },
  {
    title: 'We check our calendar',
    text: 'We look at your dates and the size of your group.',
  },
  {
    title: 'We reply to you',
    text: 'By phone, or by email if you gave an address. We tell you whether villas are free, and the tariff.',
  },
  {
    title: 'You decide',
    text: 'Nothing is booked, and no dates are held, until we have confirmed your stay with you.',
  },
];

/** The same steps for someone who has just sent the form. */
export const STEPS_AFTER_SENDING: readonly NextStep[] = [
  {
    title: 'We check our calendar',
    text: 'We look at your dates and the size of your group.',
  },
  {
    title: 'We reply to you',
    text: 'By phone, or by email if you gave an address. We tell you whether villas are free, and the tariff.',
  },
  {
    title: 'You decide',
    text: 'Nothing is booked, and no dates are held, until we have confirmed your stay with you.',
  },
];

export function NextSteps({
  steps,
  className,
}: {
  steps: readonly NextStep[];
  className?: string;
}) {
  return (
    <ol className={clsx(styles.steps, className)}>
      {steps.map((step) => (
        <li key={step.title} className={styles.step}>
          <div>
            <p className={styles.stepTitle}>{step.title}</p>
            <p className={styles.stepText}>{step.text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

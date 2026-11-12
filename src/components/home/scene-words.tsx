import clsx from 'clsx';
import type { ReactNode } from 'react';
import { ButtonLink } from '@/components/ui/button';
import { Eyebrow, Heading } from '@/components/ui/heading';
import type { HomeScene } from '@/content/home';
import styles from './home.module.css';
import { sentencePart, type SentencePart } from './sentences';

export interface SceneWordsProps {
  /** A scene of src/content/home.ts: its eyebrow, heading, text and link are shown as written. */
  scene: HomeScene;
  /** Place of the heading in the page outline. 1 is the name of the homestay, once. */
  level?: 1 | 2;
  /** Show the eyebrow and the heading. False for a later caption of the same scene. */
  heading?: boolean;
  /** Which sentences of the scene's text to show. */
  sentences?: SentencePart;
  /** Show the scene's link: `primary` for the one main action of the page, the enquiry. */
  link?: boolean | 'primary';
  /** Id for the heading, so a section can be named by it. */
  headingId?: string;
  className?: string;
  /** Anything that belongs under the words: facts, a list, phone numbers. */
  children?: ReactNode;
}

/** The words of one homepage scene, set the same way wherever the scene is shown. */
export function SceneWords({
  scene,
  level = 2,
  heading = true,
  sentences = 'all',
  link = true,
  headingId,
  className,
  children,
}: SceneWordsProps) {
  const text = sentencePart(scene.text, sentences);
  return (
    <div className={clsx(styles.words, className)}>
      {heading ? (
        <>
          <Eyebrow className={styles.wordsEyebrow}>{scene.eyebrow}</Eyebrow>
          <Heading
            level={level}
            size={level === 1 ? 'display' : 'lg'}
            id={headingId}
            className={styles.wordsHeading}
          >
            {scene.heading}
          </Heading>
        </>
      ) : null}
      {text ? <p className={styles.wordsText}>{text}</p> : null}
      {link && scene.link ? (
        <ButtonLink
          href={scene.link.href}
          variant={link === 'primary' ? 'primary' : 'secondary'}
          size={link === 'primary' ? 'lg' : 'md'}
          className={styles.wordsLink}
        >
          {scene.link.label}
        </ButtonLink>
      ) : null}
      {children}
    </div>
  );
}

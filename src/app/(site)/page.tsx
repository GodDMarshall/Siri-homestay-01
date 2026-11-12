import { MotionToggle } from '@/components/cinema/motion-toggle';
import { FilmAct } from '@/components/home/film-act';
import styles from '@/components/home/home.module.css';
import {
  DoorsScene,
  FindingUsScene,
  GroundsScene,
  LawnScene,
  TableScene,
} from '@/components/home/reading-scenes';
import { SceneRail, type RailChapter } from '@/components/home/scene-rail';
import { HEADER_OVERLAY } from '@/components/site/site-header';
import { getHomeScene, homeScenes } from '@/content/home';
import { filmActs, sceneSectionId } from '@/content/scenes';
import { site } from '@/content/site';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({ path: '/' });

/**
 * The chapters of the page, in order: one for each section. A scene that is a caption of
 * another scene's act (Morning, inside Arrival) is part of that chapter.
 */
function chapters(): RailChapter[] {
  const seen = new Set<string>();
  return homeScenes.flatMap((scene) => {
    const id = sceneSectionId(scene.id);
    if (seen.has(id)) return [];
    seen.add(id);
    return [{ id, label: scene.eyebrow }];
  });
}

/** Where a pinned act's "skip" link leads: the reading scene after it. */
function nextSection(id: 'grounds' | 'choose-a-door'): { id: string; label: string } {
  return { id, label: getHomeScene(id)?.eyebrow ?? id };
}

/**
 * The homepage: the place as a short film of its own photographs. Three acts hold a picture on
 * the screen while the visitor scrolls (arrival at dusk into morning, the path at night into the
 * courtyard, the closing invitation); between them the page reads like a walk around the
 * grounds. Words come from src/content/home.ts, pictures and timing from src/content/scenes.ts.
 */
export default function HomePage() {
  return (
    <>
      <SceneRail chapters={chapters()} />

      <div {...HEADER_OVERLAY}>
        <FilmAct
          act={filmActs.arrival}
          opening
          next={nextSection('grounds')}
          aside={{ arrival: <MotionToggle className={styles.motion} /> }}
        />
      </div>

      <GroundsScene />

      <FilmAct act={filmActs['night-path']} next={nextSection('choose-a-door')} />

      <DoorsScene />
      <LawnScene />
      <TableScene />
      <FindingUsScene />

      <FilmAct
        act={filmActs.enquire}
        after={{
          enquire: (
            <p className={styles.phones}>
              <span>Or call</span>
              {site.contact.phones.map((phone) => (
                <a key={phone.tel} className={styles.phone} href={`tel:${phone.tel}`}>
                  {phone.display}
                </a>
              ))}
            </p>
          ),
        }}
      />
    </>
  );
}

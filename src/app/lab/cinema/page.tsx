import type { Metadata } from 'next';
import { DepthStage } from '@/components/cinema/depth-stage';
import { DoorLink } from '@/components/cinema/door-link';
import { FilmGrain } from '@/components/cinema/film-grain';
import { Hotspot } from '@/components/cinema/hotspot';
import { Letterbox } from '@/components/cinema/letterbox';
import { MotionToggle } from '@/components/cinema/motion-toggle';
import { PhotoSequence } from '@/components/cinema/photo-sequence';
import { SceneCaption } from '@/components/cinema/scene-caption';
import { ScrollCue } from '@/components/cinema/scroll-cue';
import { ScrollScene } from '@/components/cinema/scroll-scene';
import { TiltToggle } from '@/components/cinema/tilt-toggle';
import { Photo } from '@/components/site/photo';
import { getMedia, type MediaId } from '@/content/media';
import { LabControls } from './lab-controls';
import styles from './lab.module.css';
import { ProgressReadout } from './progress-readout';

export const metadata: Metadata = { title: 'Motion test bench' };

interface Door {
  doorId: MediaId;
  heroId: MediaId;
  layout: 'full' | 'inset' | 'stage';
  title: string;
}

// The three journeys of the brief, each landing on a different kind of hero: a full-screen
// photograph, a smaller one (which exercises the settling move) and a depth stage.
const DOORS: Door[] = [
  { doorId: 'ext-entrance', heroId: 'garden-bed', layout: 'full', title: 'Entrance to garden bed' },
  {
    doorId: 'ext-door-path',
    heroId: 'timber-bed',
    layout: 'inset',
    title: 'Door and path to timber bed',
  },
  {
    doorId: 'ext-path-night',
    heroId: 'white-bed',
    layout: 'stage',
    title: 'Night path to white bed',
  },
];

export default function CinemaLabPage() {
  return (
    <main id="main" className={styles.page}>
      <div className={styles.intro}>
        <h1>Motion test bench</h1>
        <p className={styles.note}>
          Every building block of the motion engine on real photographs from the catalogue. Force a
          tier below to see how each one degrades. This page is not part of the public site.
        </p>
        <LabControls />
      </div>

      <section className={styles.block} id="parallax" aria-labelledby="parallax-title">
        <h2 id="parallax-title">Depth stage, pointer parallax</h2>
        <p className={styles.note}>
          Move the pointer across the picture: the lawn slides against the villas and the ridge. On
          a phone, use the tilt button at the foot of the page.
        </p>
        <div className={styles.frame} data-lab="parallax">
          <DepthStage id="ext-wide-dusk" sizes="(min-width: 76rem) 76rem, 100vw" vignette={0.25}>
            <Hotspot x={0.26} y={0.52} depth={0.17} label="The first villa" />
            <Hotspot x={0.62} y={0.5} depth={0.11} label="The second villa" side="left" />
          </DepthStage>
        </div>
      </section>

      <ScrollScene id="push" length={3} label="Scroll scene: push-in along the night path">
        <DepthStage
          id="ext-path-night"
          anchor={{ x: 0.53, y: 0.45 }}
          camera={[
            { at: 0, zoom: 1, push: 0 },
            { at: 1, zoom: 1.32, push: 1, vignette: 0.35 },
          ]}
        />
        <FilmGrain strength={0.12} />
        <Letterbox rest={0.05} />
        <SceneCaption to={0.3} placement="bottom-left" className={styles.caption}>
          <h2>Scroll scene with push-in</h2>
          <p>
            {getMedia('ext-path-night').caption}. The stage is pinned while the camera walks
            forward.
          </p>
        </SceneCaption>
        <SceneCaption from={0.55} placement="bottom-right" className={styles.caption}>
          <h2>Further along</h2>
          <p>Near bamboo grows faster than the far villa: the push follows the depth map.</p>
        </SceneCaption>
        <ProgressReadout label="Progress" />
        <ScrollCue />
      </ScrollScene>

      <ScrollScene id="sequence" length={3} label="Photograph sequence: dusk into day">
        <PhotoSequence
          frames={[
            {
              id: 'ext-wide-dusk',
              camera: [
                { at: 0, zoom: 1 },
                { at: 1, zoom: 1.06 },
              ],
            },
            {
              id: 'ext-wide-day',
              camera: [
                { at: 0, zoom: 1.06 },
                { at: 1, zoom: 1 },
              ],
            },
          ]}
        />
        <SceneCaption to={0.3} placement="bottom-left" className={styles.caption}>
          <h2>Photograph sequence</h2>
          <p>{getMedia('ext-wide-dusk').caption}.</p>
        </SceneCaption>
        <SceneCaption from={0.7} placement="bottom-left" className={styles.caption}>
          <h2>The same view by day</h2>
          <p>{getMedia('ext-wide-day').caption}.</p>
        </SceneCaption>
        <ProgressReadout label="Progress" />
      </ScrollScene>

      <section className={styles.block} id="doors" aria-labelledby="doors-title">
        <h2 id="doors-title">Doorway transition</h2>
        <p className={styles.note}>
          Each card walks through its door to the room page. Escape, a second click or 2.5 seconds
          end it; on the still tier it is an ordinary link.
        </p>
        <div className={styles.doors}>
          {DOORS.map((door) => (
            <DoorLink
              key={door.doorId}
              href={`/lab/cinema/room?hero=${door.heroId}&layout=${door.layout}`}
              doorId={door.doorId}
              heroId={door.heroId}
              className={styles.door}
            >
              <Photo
                id={door.doorId}
                sizes="(min-width: 60rem) 24rem, 100vw"
                fit="cover"
                focus
                className={styles.doorPhoto}
              />
              <span className={styles.doorText}>
                <strong>{door.title}</strong>
                <span>{getMedia(door.doorId).caption}</span>
              </span>
            </DoorLink>
          ))}
        </div>
      </section>

      <section className={styles.block} aria-labelledby="switches-title">
        <h2 id="switches-title">Switches</h2>
        <div className={styles.footer}>
          <MotionToggle />
          <TiltToggle />
        </div>
      </section>
    </main>
  );
}

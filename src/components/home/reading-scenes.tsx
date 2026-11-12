import clsx from 'clsx';
import { AskUsBadge } from '@/components/site/ask-us';
import { StatGrid } from '@/components/site/facts';
import { RoomDoors } from '@/components/stay/room-doors';
import { ButtonLink } from '@/components/ui/button';
import { askUsLabel, askUsNote, food } from '@/content/experiences';
import { estateAtAGlance } from '@/content/facts';
import { getHomeScene, type HomeScene, type HomeSceneId } from '@/content/home';
import { nearbyPlaces, roadSketch } from '@/content/location';
import { sceneBindings, type RouteStop, type ScenePrint } from '@/content/scenes';
import styles from './home.module.css';
import { Print } from './print';
import { SceneWords } from './scene-words';

interface ReadingScene {
  scene: HomeScene;
  surface: 'day' | 'night';
  prints: readonly ScenePrint[];
  route: readonly RouteStop[];
  headingId: string;
}

/** A reading scene's words and its entry in src/content/scenes.ts, or null if either is missing. */
function readingScene(id: HomeSceneId): ReadingScene | null {
  const scene = getHomeScene(id);
  const binding = sceneBindings[id];
  if (!scene || binding.kind !== 'reading') return null;
  return {
    scene,
    surface: binding.surface,
    prints: binding.prints,
    route: binding.route ?? [],
    headingId: `${id}-heading`,
  };
}

function sectionClass(surface: 'day' | 'night'): string {
  return clsx(surface === 'day' ? 'surface-day' : 'surface-night', styles.reading);
}

/**
 * Scene 3. After two pictures that fill the screen, a change of pace: three photographs as
 * prints of different sizes that drift at different rates, like things passed on a walk, and
 * the estate's figures under them.
 */
export function GroundsScene() {
  const reading = readingScene('grounds');
  if (!reading) return null;
  const [villas, door, gable] = reading.prints;
  return (
    <section
      id="grounds"
      aria-labelledby={reading.headingId}
      className={sectionClass(reading.surface)}
    >
      <div className={clsx('shell-wide', styles.grounds)}>
        <SceneWords
          scene={reading.scene}
          headingId={reading.headingId}
          className={styles.groundsWords}
        />
        {villas ? (
          <Print
            print={villas}
            sizes="(min-width: 56rem) 56vw, 100vw"
            className={styles.groundsVillas}
          />
        ) : null}
        {door ? (
          <Print print={door} sizes="(min-width: 56rem) 30vw, 72vw" className={styles.groundsDoor} />
        ) : null}
        {gable ? (
          <Print
            print={gable}
            sizes="(min-width: 56rem) 42vw, 88vw"
            className={styles.groundsGable}
          />
        ) : null}
        <StatGrid
          items={estateAtAGlance}
          label="The estate at a glance"
          className={styles.groundsStats}
        />
      </div>
    </section>
  );
}

/** Scene 5. The three room journeys: each card walks through its door to the room page. */
export function DoorsScene() {
  const reading = readingScene('choose-a-door');
  if (!reading) return null;
  const { link } = reading.scene;
  return (
    <section
      id="choose-a-door"
      aria-labelledby={reading.headingId}
      className={sectionClass(reading.surface)}
    >
      <div className={clsx('shell', styles.doors)}>
        <SceneWords scene={reading.scene} headingId={reading.headingId} link={false} />
        <RoomDoors headingLevel={3} />
        {link ? (
          <p className={styles.doorsFoot}>
            <ButtonLink href={link.href} variant="secondary">
              {link.label}
            </ButtonLink>
          </p>
        ) : null}
      </div>
    </section>
  );
}

/**
 * Scene 6. The two lawn photographs were taken on a phone, so they are shown as prints with a
 * mat, at a moderate size, never across the screen.
 */
export function LawnScene() {
  const reading = readingScene('lawn');
  if (!reading) return null;
  const [day, night] = reading.prints;
  return (
    <section id="lawn" aria-labelledby={reading.headingId} className={sectionClass(reading.surface)}>
      <div className={clsx('shell-wide', styles.lawn)}>
        <SceneWords scene={reading.scene} headingId={reading.headingId} />
        <div className={styles.lawnPrints}>
          {day ? (
            <Print
              print={day}
              framed
              sizes="(min-width: 56rem) 40vw, 80vw"
              className={styles.lawnDay}
            />
          ) : null}
          {night ? (
            <Print
              print={night}
              framed
              sizes="(min-width: 56rem) 30vw, 56vw"
              className={styles.lawnNight}
            />
          ) : null}
        </div>
      </div>
    </section>
  );
}

/**
 * Scene 7. Food from the homestay's older pages is offered as something to ask about, never as
 * a promise: each item carries the "Ask us" badge and the note explains it once.
 */
export function TableScene() {
  const reading = readingScene('table');
  if (!reading) return null;
  const [dining] = reading.prints;
  const toAskAbout = food.items.filter((item) => item.status === 'B');
  return (
    <section
      id="table"
      aria-labelledby={reading.headingId}
      className={sectionClass(reading.surface)}
    >
      <div className={clsx('shell-wide', styles.table)}>
        {dining ? <Print print={dining} sizes="(min-width: 56rem) 52vw, 100vw" /> : null}
        <SceneWords scene={reading.scene} headingId={reading.headingId}>
          {toAskAbout.length > 0 ? (
            <>
              <ul className={styles.menu}>
                {toAskAbout.map((item) => (
                  <li key={item.id} className={styles.menuItem}>
                    <span>{item.title}</span>
                    <AskUsBadge label={askUsLabel} />
                  </li>
                ))}
              </ul>
              <p className={styles.note}>{askUsNote}</p>
            </>
          ) : null}
        </SceneWords>
      </div>
    </section>
  );
}

interface RouteLabel {
  key: string;
  kind: 'road' | 'node' | 'home';
  label: string;
}

/** The names of the stops of the way in, read from the road sketch in the content. */
function routeLabels(route: readonly RouteStop[]): RouteLabel[] {
  return route.flatMap((stop): RouteLabel[] => {
    if ('road' in stop) {
      const road = roadSketch.roads.find((candidate) => candidate.id === stop.road);
      return road?.name ? [{ key: road.id, kind: 'road', label: road.name }] : [];
    }
    const node = roadSketch.nodes.find((candidate) => candidate.id === stop.node);
    return node?.label
      ? [{ key: node.id, kind: node.kind === 'homestay' ? 'home' : 'node', label: node.label }]
      : [];
  });
}

const ROUTE_CLASS: Record<RouteLabel['kind'], string | undefined> = {
  road: styles.routeRoad,
  node: styles.routeNode,
  home: styles.routeHome,
};

/**
 * Scene 8. The way in as a strip of the road sketch's own names, in the order a guest meets
 * them, and the places nearby as the content words them. The sketch itself is on /location.
 */
export function FindingUsScene() {
  const reading = readingScene('finding-us');
  if (!reading) return null;
  const stops = routeLabels(reading.route);
  return (
    <section
      id="finding-us"
      aria-labelledby={reading.headingId}
      className={sectionClass(reading.surface)}
    >
      <div className={clsx('shell-wide', styles.finding)}>
        <SceneWords scene={reading.scene} headingId={reading.headingId} />
        <div className={styles.findingSide}>
          {stops.length > 0 ? (
            <div className={styles.route}>
              <ol className={styles.routeStops} aria-label="The way to Siri Homestay">
                {stops.map((stop) => (
                  <li key={stop.key} className={clsx(styles.routeStop, ROUTE_CLASS[stop.kind])}>
                    <span className={styles.routeMark} aria-hidden="true" />
                    <span className={styles.routeLabel}>{stop.label}</span>
                  </li>
                ))}
              </ol>
              <p className={styles.routeNote}>{roadSketch.caption}</p>
            </div>
          ) : null}
          <div>
            <h3 className={styles.placesHeading}>{nearbyPlaces.heading}</h3>
            <p className={styles.placesIntro}>{nearbyPlaces.intro}</p>
            <ul className={styles.places}>
              {nearbyPlaces.places.map((place) => (
                <li key={place.id} className={styles.place}>
                  <span className={styles.placeName}>{place.name}</span>
                  {(place.travelNote ?? place.elevation) ? (
                    <span className={styles.placeNote}>{place.travelNote ?? place.elevation}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

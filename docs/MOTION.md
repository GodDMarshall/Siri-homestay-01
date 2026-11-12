# The motion system

How the site makes still photographs feel like a place you walk through, and how to build pages
with it. Everything here is hand-written WebGL and CSS: there is no three.js and no animation
library. Code: `src/lib/cinema` (maths, WebGL, state; no React) and `src/components/cinema`
(React components and their one stylesheet, `cinema.module.css`). Test bench: `/lab/cinema`
(development only).

Nothing in the motion system invents imagery. Every frame is one of the catalogue's photographs,
reframed, displaced by its own depth map, or dissolved into another photograph.

## 1. Three tiers

The tier is decided once per page load, in the browser, by `detectCapabilities`
(`src/lib/cinema/tier.ts`). The first rule that matches wins.

| Tier    | When                                                                                                                                                                                            | What the visitor gets                                                                                                                                                                                                                    |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `still` | `prefers-reduced-motion: reduce`; or the visitor's own "Reduce motion" switch; or no WebGL at all                                                                                               | Ordinary sections, photographs that do not move, sequences as stacked figures with captions, no grain, bars or scroll cue, doorway links are plain links                                                                                 |
| `lite`  | touch as the main pointer (`pointer: coarse` or `hover: none`); or viewport narrower than 768 px; or `deviceMemory` of 2 GB or less; or 2 cores or fewer; or Save-Data; or software-drawn WebGL | Shorter pinned scenes, depth stages on WebGL with smaller textures (DPR capped at 1.5, canvas at 1280 px), no pointer parallax, tilt only after a tap on `TiltToggle`, sequences as cross-fading photographs, a 0.9 s doorway transition |
| `full`  | everything else                                                                                                                                                                                 | Pointer parallax, WebGL dissolves, animated grain, the full doorway transition                                                                                                                                                           |

Two refinements, both visible in `useMotion()` as `webgl: false`: with **Save-Data** no texture or
depth map is downloaded (stages move the still photograph with CSS instead), and a **software
WebGL** (no GPU) is never asked to run the depth shader.

The two things a visitor can change while the page is open are followed live: the operating-system
preference and the switch. Hardware signals are read once; the tier does not flip while a window is
resized.

### How CSS knows the tier

The server sends the same HTML to everyone and CSS lays it out, so nothing moves when the page
becomes interactive:

- `MotionProvider` writes the tier to `<html data-motion="full|lite|still">` before the first paint
  after hydration, and keeps it there.
- The root layout renders `data-motion="still"` on the server for a returning visitor who switched
  motion off (`htmlMotionAttribute(cookies().get(MOTION_COOKIE)?.value)` from
  `src/lib/cinema/preference.ts`), so that visitor never sees the animated layout.
- Before script has run, the stylesheet decides alone: the cinematic layout is the default; the
  still layout applies under `prefers-reduced-motion: reduce` and under `scripting: none`
  (JavaScript off); the lite scene lengths apply on touch and small screens.

The switch is stored in the cookie `sh_motion=reduce` (one year, `SameSite=Lax`, no personal data).
The privacy page should mention it.

To write tier-dependent CSS of your own, key it on the attribute:

```css
:global(html[data-motion='still']) .myThing {
  /* the static presentation */
}
```

### Reading the tier in a component

```tsx
'use client';
import { useMotion } from '@/components/cinema/motion-provider';

const { tier, webgl, reduced, systemReduced, ready, setReduced } = useMotion();
```

On the server and during hydration `tier` is `'still'` and `ready` is `false`. Do not branch your
markup on the tier (that would shift the layout after hydration); use it to start or stop
behaviour, and let CSS do the layout.

## 2. Wiring (root layout and footer)

```tsx
// src/app/layout.tsx
import { CinemaRoot } from '@/components/cinema/cinema-root';
import { MOTION_COOKIE, htmlMotionAttribute, isReduceCookieValue } from '@/lib/cinema/preference';

const saved = (await cookies()).get(MOTION_COOKIE)?.value;
<html lang="en-IN" data-motion={htmlMotionAttribute(saved)}>
  <body>
    <CinemaRoot initialReduced={isReduceCookieValue(saved)}>{children}</CinemaRoot>
  </body>
</html>;
```

`CinemaRoot` (client) is the motion provider plus the single doorway overlay. It takes `children`
and an optional `initialReduced` (lets the switch render in its final position on the server).
Nesting a second `CinemaRoot` is harmless: the inner one renders its children only.

```tsx
import { MotionToggle } from '@/components/cinema/motion-toggle';

<MotionToggle />; // props: className?, label? (default "Reduce motion")
```

`MotionToggle` is a `<button role="switch">` with a visible label and a hint, a polite live region
that confirms the change, and a 44 px target. It inherits `color`, so it works on both surfaces.
When the device itself asks for reduced motion it shows as on, is `aria-disabled`, and says why.

## 3. Building blocks

All examples are server components unless they say `'use client'`. `DepthStage`, `PhotoSequence`,
`DoorLink`, `SceneCaption`, `Letterbox`, `FilmGrain`, `ScrollCue` and `Hotspot` can be rendered
from server components (they resolve the manifest on the server and send only what the browser
needs; the manifest itself is not bundled into client code by the motion system).

### ScrollScene

`import { ScrollScene } from '@/components/cinema/scroll-scene';`

A tall `<section>` whose content, the stage, stays pinned to the viewport while the visitor scrolls
through it. Scrolling is always the browser's own: nothing is intercepted, delayed or snapped.

| Prop             | Type   | Default                  | Meaning                                                                                                |
| ---------------- | ------ | ------------------------ | ------------------------------------------------------------------------------------------------------ |
| `children`       | node   |                          | Rendered inside the pinned stage                                                                       |
| `length`         | number | `2.5`                    | Height of the scene in viewport heights on the full tier. The stage is pinned for `length - 1` of them |
| `liteLength`     | number | `1 + (length - 1) * 2/3` | The same on the lite tier                                                                              |
| `smoothing`      | number | `90`                     | Time constant in ms of the progress smoothing (frame-rate independent); `0` follows the scroll exactly |
| `label`          | string |                          | `aria-label` of the section, if it has no heading of its own                                           |
| `id`             | string |                          |                                                                                                        |
| `className`      | string |                          | On the `<section>`                                                                                     |
| `stageClassName` | string |                          | On the pinned stage                                                                                    |

What it publishes:

- the CSS variable `--p` (0 to 1) on the stage, for anything that can follow it in CSS;
- the same number to children, through `useSceneProgress`;
- `data-active` on the section while it is on or near the screen.

Progress is 0 when the top of the section reaches the top of the viewport and 1 when its bottom
reaches the bottom of the viewport: exactly while the stage is pinned. A scene listens to scrolling
only while it is within 20 % of a viewport of the screen, and asks for animation frames only while
its smoothed progress is still moving.

On the still tier, with reduced motion and without JavaScript the section has its natural height,
the stage is not pinned and its children follow each other in normal flow.

```tsx
<ScrollScene id="arrival" length={3} label="Arrival">
  <DepthStage id="ext-wide-dusk" priority drift />
  <Letterbox />
  <FilmGrain />
  <SceneCaption to={0.4}>
    <h1>Siri Homestay</h1>
    <p>Joladal, Chikkamagaluru</p>
  </SceneCaption>
  <ScrollCue />
</ScrollScene>
```

```tsx
'use client';
import { useSceneProgress } from '@/components/cinema/scroll-scene';

// Called once on mount, then on every change, inside the shared animation frame. Write to the DOM
// here; do not set React state on every call. Outside a scene, and on the still tier, it is called
// once with 0.
useSceneProgress((progress) => {
  if (ref.current) ref.current.style.opacity = String(progress);
});
```

`useScene()` returns `{ subscribe(listener), getProgress() }` or `null` outside a scene.

### DepthStage

`import { DepthStage } from '@/components/cinema/depth-stage';`

One photograph with depth. A WebGL canvas draws the photograph displaced by its depth map as the
camera moves sideways (pointer or tilt) or pushes in (scroll or time). The ordinary `Photo` is in
the HTML underneath; the canvas fades in over it once the first frame has been drawn, and the
`Photo` is all there is on the still tier or when WebGL cannot be used.

| Prop         | Type                                      | Default     | Meaning                                                                                                                                                                 |
| ------------ | ----------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`         | `MediaId`                                 |             | Catalogue id                                                                                                                                                            |
| `sizes`      | string                                    | `"100vw"`   | `sizes` of the still photograph                                                                                                                                         |
| `priority`   | boolean                                   | `false`     | First stage of a page: the photograph loads at once                                                                                                                     |
| `parallax`   | boolean                                   | `true`      | Follow the pointer (full) or tilt (lite, once allowed)                                                                                                                  |
| `strength`   | number 0..1                               | `1`         | Share of the tier's parallax limit                                                                                                                                      |
| `focalDepth` | number 0..1                               | `0.5`       | The depth (0 far, 1 near) that stays put while the camera moves sideways                                                                                                |
| `camera`     | `CameraTrack`                             |             | Poses over the progress of the surrounding `ScrollScene` (below)                                                                                                        |
| `anchor`     | `{ x, y }`                                | focus point | The point of the photograph (fractions) that zooms and pushes aim at, e.g. a vanishing point                                                                            |
| `drift`      | `true` or `{ zoom?, push?, durationMs? }` | off         | A slow move that plays once while the stage is on screen, whatever the scroll position. `true` is zoom 1.05, push 0.5 over 14 s                                         |
| `exposure`   | number (stops)                            | `0`         | Added to every frame                                                                                                                                                    |
| `vignette`   | number 0..1                               | `0`         | Darkening towards the corners                                                                                                                                           |
| `grain`      | number 0..1                               | `0`         | Grain drawn into the canvas (changes only when a frame is drawn)                                                                                                        |
| `fill`       | boolean                                   | `true`      | `true`: fills the nearest positioned ancestor (a scene's stage, or your own `position: relative` box with a height). `false`: a block with the photograph's proportions |
| `className`  | string                                    |             |                                                                                                                                                                         |
| `children`   | node                                      |             | `Hotspot`s                                                                                                                                                              |

A **camera track** is a list of keys in ascending order of `at` (0 to 1). Values between keys are
blended; values a key does not name stay at rest. Types are in `src/lib/cinema/camera.ts`.

| Key property     | Range                   | Meaning                                                                                                |
| ---------------- | ----------------------- | ------------------------------------------------------------------------------------------------------ |
| `at`             | 0..1                    | Position on the timeline (scene progress)                                                              |
| `zoom`           | 1 or more               | Magnification of the whole frame                                                                       |
| `push`           | 0..1                    | Dolly along depth: near things grow more than far things. 1 is the tier's limit (7 % full, 4.5 % lite) |
| `panX`, `panY`   | -1..1                   | Slide across the spare photograph; -1 and 1 are its edges. Can never show past the photograph          |
| `lookX`, `lookY` | -1..1                   | Sideways camera offset added to pointer or tilt. 1 is the tier's limit                                 |
| `exposure`       | stops                   | -1 is half as bright, 1 twice                                                                          |
| `vignette`       | 0..1                    |                                                                                                        |
| `grain`          | 0..1                    |                                                                                                        |
| `ease`           | `'linear'` or `'inOut'` | Easing of the stretch that ends at this key. Linear by default: scroll progress is already smoothed    |

```tsx
// Walk forward along the path: the camera moves towards the far villa as the visitor scrolls.
<ScrollScene length={3} label="The path at night">
  <DepthStage
    id="ext-path-night"
    anchor={{ x: 0.53, y: 0.45 }}
    camera={[
      { at: 0, zoom: 1, push: 0 },
      { at: 1, zoom: 1.32, push: 1, vignette: 0.35 },
    ]}
  />
</ScrollScene>

// A stage on its own, in a box you size.
<div className="relative h-[70vh]">
  <DepthStage id="ext-wide-dusk" sizes="(min-width: 76rem) 76rem, 100vw" vignette={0.25} />
</div>
```

A push that should read as walking needs `zoom` as well as `push`: `zoom` moves everything, `push`
adds the difference between near and far.

### PhotoSequence

`import { PhotoSequence } from '@/components/cinema/photo-sequence';`

Several photographs of the same place, scrubbed by the progress of the surrounding `ScrollScene`,
each dissolving into the next.

| Prop                                                                                                                        | Type                              | Default | Meaning                                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frames`                                                                                                                    | `{ id, at?, camera?, anchor? }[]` |         | Two or more photographs in order. `at`: progress at which this one is shown alone (give it for all or none; default evenly spaced from 0 to 1). `camera`: a track over that photograph's own time on screen |
| `overlap`                                                                                                                   | number 0..1                       | `0.6`   | Share of the scrolling between two photographs taken by the dissolve                                                                                                                                        |
| `depthBias`                                                                                                                 | number 0..1                       | `0.6`   | How much the dissolve follows depth: above 0 the far parts change first (sky before ground). WebGL only                                                                                                     |
| `parallax`, `strength`, `focalDepth`, `exposure`, `vignette`, `grain`, `sizes`, `priority`, `fill`, `className`, `children` |                                   |         | As for `DepthStage`                                                                                                                                                                                         |

- full: one WebGL canvas dissolves between the photographs and their depth maps;
- lite: the still photographs are layered and cross-faded (no WebGL);
- still: the photographs follow each other as `<figure>`s with their catalogue captions.

```tsx
<ScrollScene length={3} label="Dusk to morning">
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
  <SceneCaption from={0.7}>
    <h2>Five villas on 4.28 acres</h2>
  </SceneCaption>
</ScrollScene>
```

The two wide views are similar but not pixel-aligned, so the dissolve is a dissolve, not a morph.

### SceneCaption

`import { SceneCaption } from '@/components/cinema/scene-caption';`

Text over the stage that arrives and leaves with the scroll progress. Pure CSS (it follows `--p`).

| Prop        | Type                                                                                            | Default         | Meaning                                                                 |
| ----------- | ----------------------------------------------------------------------------------------------- | --------------- | ----------------------------------------------------------------------- |
| `children`  | node                                                                                            |                 | Headings, paragraphs, links                                             |
| `from`      | 0..1                                                                                            | `0`             | Progress at which the text has fully arrived. `0`: there from the start |
| `to`        | 0..1                                                                                            | `1`             | Progress at which it starts to leave. `1`: stays to the end             |
| `fade`      | number                                                                                          | `0.08`          | Share of the scene's progress it takes to arrive and to leave           |
| `placement` | `'bottom-left'`, `'bottom-center'`, `'bottom-right'`, `'center'`, `'center-left'`, `'top-left'` | `'bottom-left'` | Keep it off bright windows                                              |
| `className` | string                                                                                          |                 |                                                                         |

A scrim is always drawn behind the text: a dark pane at 70 % with a feathered edge, which keeps
plaster text above 4.5:1 on a white wall. The text is in the document at all times, in order, and
a caption that receives keyboard focus shows itself. On the still tier it is an ordinary block.

### Letterbox, FilmGrain, ScrollCue

```tsx
import { Letterbox } from '@/components/cinema/letterbox';
import { FilmGrain } from '@/components/cinema/film-grain';
import { ScrollCue } from '@/components/cinema/scroll-cue';

<Letterbox rest={0.05} delayMs={300} durationMs={1800} />
<FilmGrain strength={0.12} />
<ScrollCue label="Scroll" />
```

- `Letterbox`: two dark bars that start closed and open onto the picture (a CSS animation, so it
  plays without script). `rest` is the share of the stage height each bar keeps once open (0 to
  0.2, default 0).
- `FilmGrain`: one small tile of static noise (an inline SVG, no download, no script), repeated.
  On the full tier it is jogged ten times a second and blended with `overlay`; on lite it is
  static, fainter and unblended. `strength` is its opacity (default 0.1). `fixed` covers the whole
  viewport instead of the nearest positioned ancestor. Inside a `ScrollScene` the animation pauses
  while the scene is away.
- `ScrollCue`: a hint at the foot of the first scene; fades over the first 7 % of the scene.

All three are decoration: `aria-hidden`, and not rendered at all on the still tier.

### Hotspot

`import { Hotspot } from '@/components/cinema/hotspot';`

A labelled point on the photograph of a `DepthStage`; pass it as a child of the stage.

| Prop        | Type                | Default     | Meaning                                                                                                                      |
| ----------- | ------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `x`, `y`    | 0..1                |             | Position on the photograph (fractions from its top-left corner), not on the screen                                           |
| `label`     | string              |             | Accessible name; shown on hover and keyboard focus, always shown on touch screens                                            |
| `href`      | string              |             | Makes it a link                                                                                                              |
| `onSelect`  | function            |             | Makes it a button (client components only)                                                                                   |
| `depth`     | 0..1                | focal depth | Grey level of the depth map at that point (0 far, 1 near): the hotspot then slides with the parallax like the thing it marks |
| `side`      | `'right'`, `'left'` | `'right'`   | Side the label opens on                                                                                                      |
| `className` | string              |             |                                                                                                                              |

The position follows the photograph's crop at every screen shape in CSS alone (container query
units), and the layer follows the camera's zoom and pan. The target is 44 px.

```tsx
<DepthStage id="ext-wide-dusk">
  <Hotspot x={0.26} y={0.52} depth={0.17} label="Walk to the villas" href="/explore/villas" />
</DepthStage>
```

To make a hotspot open a door, wrap your own element in a `DoorLink` and give the stage's box an
`id` to start from (see `originId` below).

### TiltToggle

`import { TiltToggle } from '@/components/cinema/tilt-toggle';`

`<TiltToggle label="Tilt to look around" />`: a button that switches device-tilt parallax on.
Nothing listens to the motion sensors until it is pressed, on any platform; on iOS the press also
brings up the system's permission prompt. It renders nothing except on a touch device on the lite
tier with WebGL in use. The resting pose is the pose the phone is in when the button is pressed;
14 degrees either way is the full offset.

## 4. The doorway transition

### What the visitor sees

1. The doorway photograph lifts off the clicked card and fills the screen while the old page fades
   to dark (0.25 to 0.45 s).
2. Without a pause the camera walks to the door: the photograph grows around the point it is heading
   for, at a steady pace that eases to rest (1.0 to 1.35 s). The door opening goes dark, as a
   doorway does seen from daylight (by night it glares), and the room's bed photograph comes up out
   of it, dim at first, clipped to the opening. The room is taken to be further away than the door
   frame, so the frame sweeps past faster than the room grows. Outside burns out to white (by
   night, falls to black).
3. The route changes underneath as soon as the old page is hidden (0.22 s after the click, 0.15 s
   on lite).
4. When the room page has rendered and its hero has decoded, the room photograph is exactly where
   the hero is; if the hero is not full-screen it first draws back onto it (0.26 s). The overlay
   then dissolves (0.26 s) and focus moves to the page's `<h1>`.

Total on the full tier: about 1.5 to 2.1 s (2.3 s with the settling move). Lite: about 0.9 s, the
same journey with fewer keyframes. Still: `DoorLink` is an ordinary link.

### DoorLink

`import { DoorLink } from '@/components/cinema/door-link';`

| Prop        | Type      | Default  | Meaning                                                                                                            |
| ----------- | --------- | -------- | ------------------------------------------------------------------------------------------------------------------ |
| `href`      | string    |          | The room page                                                                                                      |
| `doorId`    | `MediaId` |          | The doorway photograph                                                                                             |
| `region`    | string    | `'door'` | Name of the door opening among that photograph's `regions` in the manifest                                         |
| `heroId`    | `MediaId` |          | The photograph the room page shows as its hero (the bed)                                                           |
| `children`  | node      |          | The clickable card. If it contains a `Photo` of `doorId`, the journey starts from exactly that image, crop and all |
| `className` | string    |          | On the `<a>`                                                                                                       |
| `originId`  | string    |          | `id` of another element to start from instead of the link (e.g. the full-screen stage a hotspot sits on)           |
| `label`     | string    |          | `aria-label`, if the card's own text is not enough                                                                 |

It renders a real `<Link href prefetch>`. Modified clicks, middle clicks and "open in new tab" are
left to the browser; Enter and Space both activate it. The route is prefetched when the card comes
on screen and again on hover, focus and touch (production only: `next dev` does not prefetch); the
two photographs the overlay needs are warmed at low priority when the card is on screen (full tier)
or on hover, focus and touch (both tiers), and never with Save-Data.

If the manifest has no such region the component renders a plain link. If the card shows some other
picture, the doorway photograph fades in over it instead of growing out of it.

```tsx
<DoorLink href="/stay/garden-room" doorId="ext-entrance" heroId="garden-bed" className="room-card">
  <Photo
    id="ext-entrance"
    sizes="(min-width: 60rem) 24rem, 100vw"
    fit="cover"
    focus
    className="room-card__photo"
  />
  <span className="room-card__text">The Garden Room</span>
</DoorLink>
```

Doorways measured in the manifest today: `ext-entrance` (door, window), `ext-door-path` (door),
`ext-path-night` (door: the far villa's entrance, a 25 times push), `garden-door-view` and
`rose-door-view` (doors seen from inside).

### DoorwayArrival (on the room page)

`import { DoorwayArrival } from '@/components/cinema/doorway-arrival';`

```tsx
<div className="room-hero" data-doorway-hero="">
  <DepthStage id="garden-bed" priority drift />
  <DoorwayArrival photo="garden-bed" />
</div>
<h1>The Garden Room</h1>
```

Put it inside the element that frames the hero photograph: the nearest ancestor with
`data-doorway-hero`, or else its parent, is measured, together with the first `<img>` inside it
(its box, `object-fit` and `object-position`). `photo` is the hero's catalogue id; it only lets the
component notice when one room page replaces another. It renders a hidden `<span>` and does
nothing when the page was reached any other way.

Rules for the room page:

- The hero must be the photograph named as `heroId`, shown with `object-fit: cover` (a `Photo` with
  `fit="cover"`, or a `DepthStage`). Any size and position works; a full-screen hero needs no
  settling move.
- **No `loading.tsx`** on the route: it would let the address change before the room exists
  (docs/NEXT16_NOTES.md, section 8).
- One `<h1>` inside `<main>`: focus goes there. Mark another element with `data-doorway-focus` to
  override.
- A destination without the marker (an error page, `not-found`) is revealed 0.2 s after the
  address changes, with a plain dissolve.

### The visitor is never trapped

Any of these ends the transition at once (a 0.14 s fade) and shows the room page:

- Escape, or any other key press that is not a modifier;
- a second click or tap anywhere (the overlay swallows it, so it cannot activate something on the
  page beneath; it stays in place, invisible, until the finger lifts);
- the browser's back button (the visitor returns to the page they came from, scroll position
  restored by the framework);
- 2.5 seconds after the click, whatever has or has not arrived (`DOORWAY_WATCHDOG_MS`). If the room
  page is still loading then, the visitor sees the page they were on until it arrives, as with any
  slow link, and focus moves to the heading when it does.

### How it is built

- `planDoorway` (`src/lib/cinema/door-camera.ts`) turns the geometry (card rectangle, viewport,
  door region, focus points) into about 85 samples of where every layer sits; it is pure and
  unit-tested: the first sample is exactly the card, the last has the door covering the screen and
  the room photograph where a full-screen `object-fit: cover` hero would be, every clip stays on
  screen and every clip is always filled.
- The overlay (`DoorwayTransition`, mounted by `CinemaRoot`) plays the samples as Web Animations
  keyframes on **`transform` and `opacity` only**. No script runs per frame: the compositor plays
  it, so it keeps its pace while React renders the room page.
- The door-shaped clip is two nested boxes with `overflow: hidden`, each moved by a translation
  only. Every keyframe value is a sum of the sampled coordinates, so the clip, the door frame and
  the room stay registered between keyframes, in every browser.
- The transform is animated on the `<img>` elements themselves, which browsers composite straight
  from the decoded bitmap: nothing is repainted as the clip opens and nothing blurs as the camera
  pushes in beyond what the photograph holds.
- The first frames use the very file the card is showing (already decoded); the 1920 px file is
  swapped in when it has decoded.
- The overlay is `aria-hidden`, holds nothing focusable and announces nothing. The route change is
  announced by the framework as for any link.

Known limit: door regions in the manifest are rectangles fitted through doorways photographed at an
angle, so for a few frames the edge of the room can sit a few pixels off the door frame. Exact
four-corner regions in the manifest would allow an exact fit.

The house easing (`cubic-bezier(0.22, 1, 0.36, 1)`) is used for everything that settles: the
settling move, captions, switches, the letterbox. The camera's walk uses its own curve, because it
starts from rest on a click and must hand over from the lift without a change of speed; it never
overshoots.

## 5. Recipes

**Add a scene to a page.** Put a `ScrollScene` in the page; inside it one `DepthStage` or
`PhotoSequence` and any number of `SceneCaption`s. Choose `length` so the reading time fits (2 to 3
for one idea; add about 1 per extra caption). Give the first stage of the page `priority`. Keep
camera moves small: a `zoom` of 1.1 to 1.35 and `push` up to 1 reads as walking; more than that
shows the pixels (the photographs are about 1,300 px wide). Check it at `/lab/cinema`-style extremes:
a 390 px phone, reduced motion, JavaScript off.

**Add a door.** Measure the opening in `src/content/media.meta.ts` (`regions.door`, fractions) and
run `npm run media:build`. Link with `DoorLink` from a card that shows the doorway photograph. On
the room page put the bed photograph first, with `DoorwayArrival` inside its frame, and no
`loading.tsx`.

**Follow scroll progress in your own component.** CSS: use `var(--p)` anywhere inside the stage
(`opacity: clamp(0, (var(--p) - 0.2) / 0.1, 1)`). Script: `useSceneProgress`.

**Animate something yourself.** Subscribe to the shared loop instead of calling
`requestAnimationFrame`: `const stop = frameLoop().subscribe(callback, 'update')` from
`src/lib/cinema/frame.ts`, and call `stop()` as soon as you are at rest. Read layout in the
`measure` pass and write styles in `update` or `render`.

## 6. Performance

### Budget

| What                           | Budget                                                                                                                                                                                    |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Script per animation frame     | Under 1 ms on average, under 8 ms worst case                                                                                                                                              |
| Idle page                      | No animation frames requested at all                                                                                                                                                      |
| Doorway transition             | No script per frame; set-up under 10 ms; every frame on time                                                                                                                              |
| Canvas size                    | Device pixel ratio capped at 2 (full) and 1.5 (lite); never wider than 2048 px (full) or 1280 px (lite)                                                                                   |
| Textures per stage             | Photograph: the smallest WebP variant that covers the drawn size, at most 1920 px (full) or 1080 px (lite). Depth: the 512 px map, reduced to 384 px (full) or 256 px (lite), one channel |
| Texture reads per pixel        | At most 15 (full) or 10 (lite) while the camera is off its resting pose; 1 at rest                                                                                                        |
| WebGL contexts alive at once   | 4 (full), 2 (lite); a stage gives its context back 1.5 s after it has left the neighbourhood of the screen                                                                                |
| Extra downloads with Save-Data | None                                                                                                                                                                                      |

### How the budget is kept

- One `requestAnimationFrame` loop for everything (`frame.ts`), with `measure`, `update` and
  `render` passes so nothing reads layout after another component has written styles. Subscribers
  leave the loop when they come to rest; the loop stops when empty and while the tab is hidden.
- A stage draws only when its frame differs from the one on screen (it compares a short list of numbers), only
  while it is on screen (IntersectionObserver), and with the depth walk switched off whenever the
  camera is at rest.
- Photographs are fetched and decoded off the main thread (`createImageBitmap`), and never before
  the still photograph is already showing.
- Opening a context and compiling the shader are the two things that can block: a stage that is
  only approaching the screen waits for a pause in scrolling to do them, and the shader is compiled
  without asking for the result until the driver reports it is done (where the browser supports
  `KHR_parallel_shader_compile`).
- Resizes are debounced (150 ms); the canvas is redrawn in the same task as its size is set.
- `webglcontextlost` falls back to the still photograph at once; `webglcontextrestored` rebuilds
  the program and textures. Unmounting deletes textures, program and buffer and gives the context
  back immediately (`WEBGL_lose_context`), rather than waiting for garbage collection.

### What was measured

Headless Chromium 1440 x 900 and 390 x 844 (touch, DPR 2), `next dev`, 12 Nov 2026. **This machine
has no GPU: WebGL is drawn by SwiftShader on the CPU**, so the frame intervals of the depth stage
are those of a software renderer and say nothing about a real device; the script times and the
compositor-only numbers do carry over.

| Measurement                                               | Full, 1440 x 900                                                                        | Lite, 390 x 844                        |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------- |
| Idle page: frame-loop subscribers, frames run in 3 s      | 0, 0                                                                                    | 0, 0                                   |
| Scroll through a pinned depth scene: frame interval       | median 16.7 ms, mean 85 ms, p95 283 ms                                                  | median 16.7, mean 23, p95 50           |
| Same: script per frame in the shared loop (mean, max)     | 0.55 ms, 4.8 ms                                                                         | 0.31 ms, 1.9 ms                        |
| Pointer parallax, redrawing every frame: frame interval   | mean 177 ms (software WebGL)                                                            | not applicable (no pointer parallax)   |
| Same: script per frame (mean, max)                        | 0.32 ms, 5.6 ms                                                                         |                                        |
| Doorway transition: frame interval over the whole journey | mean 16.7 ms, max 16.8 ms, 0 frames late                                                | mean 16.7 ms, max 16.8 ms, 0 late      |
| Doorway transition: set-up script at the click            | 5 to 7 ms (85 keyframes per layer)                                                      | 3.6 ms (19 keyframes)                  |
| Doorway transition: long tasks                            | none                                                                                    | none                                   |
| Main-thread blocks seen (software renderer)               | context creation up to 205 ms, shader link up to 183 ms, one texture upload up to 28 ms | context 99 ms, link 12 ms, upload 5 ms |

The blocks in the last row are one-off, are scheduled away from scrolling where possible, and on a
GPU are typically a few milliseconds each; they should be measured again on real hardware before
launch.

## 7. Limits of depth-map parallax, and how the settings avoid them

The depth maps are estimates from a small model (Depth Anything V2 Small), and a single photograph
holds nothing behind the things in it.

| Limit                                                                                                        | What is done about it                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Depth edges do not sit exactly on the photograph's edges, so thin things tear (bamboo leaves, pergola slats) | Every depth map is reduced, spread outwards by one texel and blurred before use (`depth-soften.ts`). A near object then carries a rim of its background with it and its own outline stays whole. Verified on the bamboo of `ext-path-night` at the extreme pointer positions |
| Moving the camera uncovers what the photograph never recorded                                                | Displacement is capped: the nearest and the farthest thing differ by at most 2.5 % of the stage width (1.5 % on lite), as the catalogue recommends; `push` by at most 7 % (4.5 %). The uncovered sliver is filled by stretching the softened background                      |
| A shifted photograph would show its own edge                                                                 | Each stage enlarges its photograph by a fixed "overscan" (3.9 % for a 3:2 photograph at full strength) and every frame is clamped inside the photograph. The same enlargement is in the server HTML, so the canvas fades in without a jump                                   |
| Near surfaces must hide far ones, not the other way round                                                    | The shader walks from near to far and takes the first surface it meets, then refines the hit by bisection                                                                                                                                                                    |
| The photographs are small (about 1,300 px; phone photographs noisier)                                        | Camera zooms stay modest, the canvas is never drawn above 2048 px, and grain and vignette are available to cover enlargement. Phone photographs (`client-2026`) should not be full-bleed stages at all                                                                       |
| Bedroom windows are blown out                                                                                | Keep `SceneCaption`s off them (`placement`); the scrim copes, but the picture suffers                                                                                                                                                                                        |
| A dissolve between two photographs is not a morph                                                            | `depthBias` lets the far parts lead, which reads as light changing rather than as two pictures sliding                                                                                                                                                                       |

For a photograph that still misbehaves, lower `strength` on that stage (0.5 halves the shift) or
raise `focalDepth` towards the part that tears, so that part moves least.

## 8. Testing

- `npx vitest run --project unit tests/unit/cinema`: tier table, scroll progress and smoothing,
  easing bounds, pointer and tilt normalisation, the door camera and the whole doorway plan, stage
  framing, camera tracks and sequences, the frame loop, the depth softening, the context budget and
  a check that `chooseVariant` agrees with the manifest's `pickVariant` for every photograph.
- `/lab/cinema`: every component on real photographs, with a panel that forces each tier, shows
  what decided the tier, counts live WebGL contexts and frame-loop subscribers, and reports script
  time per frame and the last doorway's set-up time. "Let a software renderer draw the depth
  stages" is for headless browsers only.
- Headless Chromium needs `--enable-unsafe-swiftshader --use-angle=swiftshader
--ignore-gpu-blocklist` for WebGL.

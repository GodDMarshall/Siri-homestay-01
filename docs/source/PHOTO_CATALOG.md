# Photograph catalogue

All imagery on the site is from this list. Originals live in `assets-src/photos/`; a depth map for
each is in `assets-src/depth/` (same relative path, `.png`; white = near). `npm run media:build`
produces the web variants and `src/content/media.generated.ts`.

Two sources:

- **site-2016**: 23 professional photographs downloaded from the gallery of sirihomestay.in
  (uploaded 2016). About 1,300 px wide. These are the best images and carry the cinematic scenes.
- **client-2026**: 7 phone photographs sent by the client on 12 Nov 2026. 1,600 x 1,200, noisy,
  heavier compression. They show the property as it is now (grown bamboo, the lawn, parking).
  Use them at moderate size, never as a full-bleed hero.

The property has matured since 2016: bamboo that was knee-high is now a tall screen. Captions on
2016 photographs must not say "today".

`id` is the key used in code. Regions are fractions of width and height from the top-left corner,
measured by eye on the original; **verify each one against the image before using it**.

## Exterior and grounds

| id | file | What it shows | Best use |
| -- | ---- | ------------- | -------- |
| `ext-wide-dusk` | site-2016/siri-hs-4260.jpg | Two gabled villas glowing at dusk across open lawn, forested ridge behind, pink-violet sky | Opening scene. Depth: lawn near, villas mid, ridge far |
| `ext-wide-day` | site-2016/siri-hs-4189.jpg | Nearly the same view in daylight: two gabled villas, a third roof between them, dry-season lawn | Pair with `ext-wide-dusk` for a dusk-to-day scroll dissolve (similar vantage, not pixel-aligned) |
| `ext-villas-day` | site-2016/siri-hs-4194.jpg | Closer daytime view, pergolas, young bamboo, red earth, blue sky | Grounds section |
| `ext-villa-gable` | site-2016/siri-hs-4177.jpg | One villa with terracotta roof and satellite dish, stone-and-grass courtyard, tree trunk in the foreground | Architecture section; foreground tree gives strong parallax |
| `ext-door-path` | site-2016/siri-hs-4197.jpg | Villa wall with an open wooden door (left), picture window, paver path leading away to another villa | Approach shot before a doorway. Door opening about x 0.055-0.165, y 0.30-0.62 |
| `ext-entrance` | site-2016/siri-hs-4201.jpg | Close on an open doorway (left) showing floor, desk with kettles and wardrobe inside; picture window with green curtains and a bed; pergola; bamboo leaves in the right foreground; water trough under the window | **The doorway shot.** Door opening about x 0.03-0.225, y 0.13-0.80 |
| `ext-courtyard-dusk` | site-2016/siri-hs-4250.jpg | Stone-paved courtyard at dusk, wall lamps lit, three villas. Two people stand in a far doorway (small) | Courtyard scene. People visible: confirm consent |
| `ext-courtyard-night` | site-2016/siri-hs-4271.jpg | Courtyard at night, grass-jointed pavers, lit villa gable | Night scene |
| `ext-path-night` | site-2016/siri-hs-4265.jpg | Paver path between two villas leading to a third with a star-burst lamp; pergolas left and right; bamboo both sides | **Walk-forward scene** (strong one-point perspective; vanishing point about x 0.53, y 0.42) |
| `ext-villa-dusk` | site-2016/siri-hs-4266.jpg | Single villa at dusk, pergola, bamboo, stepping stones, orange horizon | Villa card, section break |
| `lawn-day` | client-2026/lawn-day.jpg | The lawn in daylight: volleyball net, three garden parasols with tables, stepping stones, bamboo leaves overhead | Lawn section |
| `lawn-night` | client-2026/lawn-night.jpg | The lawn at night under flood lamps, volleyball net, parasols, a dog asleep on a stone circle | Lawn section (night) |
| `lawn-parasol` | client-2026/lawn-parasol.jpg | Parasol table under a tree, row of potted plants, paved parking beyond | Lawn / parking |
| `bamboo-night` | client-2026/bamboo-villa-night.jpg | Tall golden bamboo lit at night in front of a villa's windows | Shows how the planting has grown |
| `water-window` | client-2026/villa-window-water.jpg | A villa's picture window with a blue-painted water trough beneath it, mature bamboo, bed visible inside | Detail |
| `parking-a` | client-2026/parking-villa.jpg | Paved parking court beside a hip-roofed villa | Arrival / practical information |
| `parking-b` | client-2026/parking-villas.jpg | Parking court, potted plants, two villas | Arrival / practical information |

## Interiors

| id | file | What it shows | Room journey |
| -- | ---- | ------------- | ------------ |
| `timber-bed` | site-2016/siri-hs-4135.jpg | Double bed with dark wood headboard, white linen, magenta throw; timber-panelled ceiling; floral curtains; window onto another villa; sofa chair. A person is visible outside the window, small | Timber Room **focal bed shot** |
| `timber-bed-side` | site-2016/siri-hs-a.jpg | Same room from the other side; window onto lawn | Timber Room |
| `timber-window` | site-2016/siri-hs-4142.jpg | From the bed towards the wide picture window, wardrobe, desk, doorway | Timber Room |
| `timber-wardrobe` | site-2016/siri-hs-4145.jpg | Wardrobe, dressing table with mirror, bathroom seen through its door | Timber Room |
| `bath-beige` | site-2016/siri-hs-4148.jpg | Bathroom: beige stone-look tiles, counter-top basin on a granite shelf, mirror, shower, window | Timber Room bathroom |
| `garden-bed` | site-2016/siri-hs-4205.jpg | Double bed, white linen, dark frame; three-panel sliding glass doors to the garden; green curtain; sofa chair; glossy white floor | Garden Room **focal bed shot** |
| `garden-door-view` | site-2016/siri-hs-5.jpg | Inside looking out: timber ceiling, green curtains, wall TV, open door onto the paved courtyard and the next villa | Garden Room. Open door region about x 0.71-0.99, y 0.02-0.98 |
| `white-bed` | site-2016/siri-hs-4209.jpg | Double bed, white linen; wardrobe, red-framed mirror, white panelled door, sofa chair | White Room **focal bed shot** |
| `white-dresser` | site-2016/siri-hs-4224.jpg | Same room: door, dressing table, wardrobe, sofa chair, corner of the bed | White Room |
| `bath-grey` | site-2016/siri-hs-4214.jpg | Portrait. Bathroom with grey tiles, wall-hung WC, basin, tall window | White Room (association unverified) |
| `bath-slate` | site-2016/siri-hs-4245.jpg | Portrait. Bathroom with multi-colour slate tiles, WC, basin, window | Gallery / White Room (association unverified) |
| `rose-door-view` | site-2016/siri-hs-6.jpg | Inside looking out: timber ceiling, rose curtains, wall TV, open door to the path, corner of a bed | Gallery; can serve as a "looking back" shot |
| `dining` | site-2016/siri-hs-4170.jpg | Dining room: six-seat wooden table, refrigerator, crockery cabinet, wash basin, timber ceiling | Dining section |

## Brand files (`assets-src/brand/`)

| file | Notes |
| ---- | ----- |
| `logo-2016.jpg` | The existing logo, only 106 x 149 px: a green roof line with an upturned eave, a green leaf-and-branch motif beneath it, "SIRI" in heavy olive-gold capitals, "homestay" in green script. Too small to reuse; the new identity redraws the idea as SVG and is flagged for approval |
| `location-map-2016.jpg` | Schematic road map (800 x 800). The new site redraws it as an accessible SVG using the same road names |
| `favicon-2020.png` | 32 px favicon |

## Not used

The existing site also holds four small scenic images of nearby peaks (`1.jpg` to `4.jpg`) and a
Bhadra sanctuary photograph. Their origin and licence are unknown, so they are **not** used.

## Notes for motion work

- Depth maps are estimates (Depth Anything V2 Small). Keep displacement gentle: thin bamboo and
  pergola slats tear if pushed. Suggested maximum shift 2.5 % of width on desktop, 1.5 % on phones.
- Photographs are small. Do not show any of them wider than about 1.5 times their pixel width
  without the grain and vignette treatment; phone photographs never above their own size.
- Bedroom photographs have bright windows: keep text off the window areas.

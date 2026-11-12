# Design system

The identity of the Siri Homestay site: tokens, type, components, the logo, and the rules for
using them. Owner: design-system (see `docs/ARCHITECTURE.md`, section 3).

- **See it:** run the site and open `/lab/design`. Every token and component is there, on both
  surfaces and in every state. The lab answers "not found" in a production build.
- **Tokens:** `src/app/globals.css` (`@theme`), mirrored as data in `src/components/ui/tokens.ts`.
- **Components:** `src/components/ui` (general) and `src/components/site` (this site's blocks).
  Their styles are `src/components/ui/ui.css` and `src/components/site/site.css`.
- **Tests:** `tests/unit/design` fails when the CSS and the tokens module drift apart, when any
  pair below drops under WCAG 2.2 AA, or when the structured data gains an unverified field.

## 1. The idea

The place supplies the palette: terracotta roofs, white plaster walls, golden bamboo, the forested
ridge behind the villas, and the violet sky of the dusk photograph. Nothing is borrowed from a
template.

- **Two surfaces.** _Night_ (forest-950 ground, plaster text) for cinematic sections, the header,
  the footer and the dashboard chrome. _Day_ (plaster-50 ground, forest-950 text) for reading
  pages. Components use semantic colours only, so each one works on both.
- **Two typefaces.** Fraunces Variable carries the voice (headings, figures, the logo). Manrope
  Variable carries the information (text, labels, controls).
- **One motif.** The roof line with its upturned eave, from the logo. It opens every eyebrow, sits
  under the current page in the navigation and marks the current page in the phone menu.
- **One curve.** `cubic-bezier(0.22, 1, 0.36, 1)`: slow and continuous, like walking. Nothing
  bounces.
- **Lamplight.** On night the primary action is bamboo-300, the colour of the wall lamps on the
  bamboo, and it glows on hover (`--shadow-lamp`). On day it is forest-800.

## 2. Colour

### 2.1 Palette

The eleven anchor colours of `docs/ARCHITECTURE.md` section 10 are unchanged. The other steps
were added to give each hue a usable scale. The Tailwind default palette is removed
(`--color-*: initial`): `bg-red-500`, `text-gray-600` and the like produce nothing. `white`,
`black`, `transparent` and `current` remain.

Each colour is a utility (`bg-forest-950`, `text-bamboo-300`, `border-plaster-300`) and a CSS
variable (`var(--color-forest-950)`). The two right-hand columns give the contrast ratio against
the day ground and the night ground.

**Forest: the ridge and the canopy**

| Token        | Hex       | On plaster-50 | On forest-950 |
| ------------ | --------- | ------------- | ------------- |
| `forest-975` | `#09110d` | 17.28         | 1.05          |
| `forest-950` | `#0d1712` | 16.51         | 1.00          |
| `forest-900` | `#13231b` | 14.77         | 1.12          |
| `forest-800` | `#1c3528` | 11.93         | 1.38          |
| `forest-700` | `#264a36` | 8.97          | 1.84          |
| `forest-600` | `#2f5a41` | 7.13          | 2.32          |
| `forest-500` | `#47795c` | 4.56          | 3.62          |
| `forest-400` | `#6f9c82` | 2.81          | 5.88          |
| `forest-300` | `#9dbdaa` | 1.84          | 8.96          |
| `forest-200` | `#c6d9cd` | 1.33          | 12.37         |
| `forest-100` | `#e3ede6` | 1.08          | 15.26         |

**Bamboo: culms, and lamplight on them**

| Token        | Hex       | On plaster-50 | On forest-950 |
| ------------ | --------- | ------------- | ------------- |
| `bamboo-900` | `#3a2f0a` | 11.92         | 1.39          |
| `bamboo-800` | `#5a480c` | 8.01          | 2.06          |
| `bamboo-700` | `#6f5a10` | 6.03          | 2.74          |
| `bamboo-600` | `#a3861f` | 3.17          | 5.21          |
| `bamboo-500` | `#c5a332` | 2.19          | 7.54          |
| `bamboo-400` | `#d4b853` | 1.76          | 9.39          |
| `bamboo-300` | `#e2cb7c` | 1.45          | 11.38         |
| `bamboo-200` | `#eedfa9` | 1.20          | 13.73         |
| `bamboo-100` | `#f7efd3` | 1.04          | 15.88         |

**Terracotta: roof tiles**

| Token            | Hex       | On plaster-50 | On forest-950 |
| ---------------- | --------- | ------------- | ------------- |
| `terracotta-900` | `#3a1c12` | 14.00         | 1.18          |
| `terracotta-800` | `#6f311c` | 8.89          | 1.86          |
| `terracotta-700` | `#934429` | 6.12          | 2.70          |
| `terracotta-600` | `#b0563a` | 4.47          | 3.69          |
| `terracotta-500` | `#c66f52` | 3.27          | 5.05          |
| `terracotta-300` | `#e6a993` | 1.81          | 9.11          |
| `terracotta-200` | `#f0c9ba` | 1.38          | 11.99         |
| `terracotta-100` | `#f7e2d9` | 1.13          | 14.66         |

**Laterite: red earth**

| Token          | Hex       | On plaster-50 | On forest-950 |
| -------------- | --------- | ------------- | ------------- |
| `laterite-700` | `#7a3f27` | 7.38          | 2.24          |

**Plaster: villa walls and paving stone**

| Token         | Hex       | On plaster-50 | On forest-950 |
| ------------- | --------- | ------------- | ------------- |
| `plaster-0`   | `#fffdf8` | 1.09          | 17.99         |
| `plaster-50`  | `#f7f3ea` | 1.00          | 16.51         |
| `plaster-100` | `#f0eadc` | 1.08          | 15.25         |
| `plaster-200` | `#e6dcc8` | 1.23          | 13.44         |
| `plaster-300` | `#d4c7ad` | 1.51          | 10.95         |
| `plaster-400` | `#b3a68a` | 2.17          | 7.61          |
| `plaster-500` | `#857d68` | 3.70          | 4.47          |

**Dusk: the sky after sunset**

| Token      | Hex       | On plaster-50 | On forest-950 |
| ---------- | --------- | ------------- | ------------- |
| `dusk-900` | `#191a2c` | 15.47         | 1.07          |
| `dusk-800` | `#262640` | 13.23         | 1.25          |
| `dusk-700` | `#3b3558` | 10.33         | 1.60          |
| `dusk-600` | `#5b5078` | 6.62          | 2.49          |
| `dusk-400` | `#8d7fa6` | 3.32          | 4.98          |
| `dusk-300` | `#ada2c2` | 2.17          | 7.60          |
| `dusk-200` | `#cbc3da` | 1.53          | 10.76         |
| `dusk-100` | `#e9e5f0` | 1.12          | 14.74         |

**Lichen: green-greys for quiet text**

| Token        | Hex       | On plaster-50 | On forest-950 |
| ------------ | --------- | ------------- | ------------- |
| `lichen-700` | `#3f4d44` | 8.05          | 2.05          |
| `lichen-600` | `#56625a` | 5.76          | 2.87          |
| `lichen-500` | `#6f7d72` | 3.91          | 4.23          |
| `lichen-400` | `#8a988c` | 2.73          | 6.05          |
| `lichen-300` | `#b7c2b6` | 1.66          | 9.93          |

### 2.2 Surfaces and semantic colours

Put `surface-night` or `surface-day` on an element (a section, a card, the body of a page) and
everything inside that uses semantic colours follows. The class also sets the background, the
text colour, `color-scheme` (so native date pickers and selects match) and the body weight (450
on day, 400 on night, because light text on a dark ground reads heavier). Surfaces nest.

Day is the default of the page. The canvas behind the page (`html`) is forest-950, because the
header and the footer are night: overscroll at either end shows forest, not plaster.

Semantic colours are utilities too: `bg-ground`, `bg-raised`, `text-ink`, `text-ink-muted`,
`border-line`, `text-accent`, `text-danger`, `bg-info-soft` and so on.

| Token           | Day                      | Night                    | Used for                                                                        |
| --------------- | ------------------------ | ------------------------ | ------------------------------------------------------------------------------- |
| `ground`        | `plaster-50` #f7f3ea     | `forest-950` #0d1712     | Page background of the surface                                                  |
| `raised`        | `plaster-0` #fffdf8      | `forest-900` #13231b     | Cards, inputs, dialogs: one step towards the light                              |
| `sunken`        | `plaster-100` #f0eadc    | `forest-975` #09110d     | Wells: disabled inputs, neutral badges, code                                    |
| `ink`           | `forest-950` #0d1712     | `plaster-50` #f7f3ea     | Body text and headings                                                          |
| `ink-muted`     | `lichen-700` #3f4d44     | `lichen-300` #b7c2b6     | Secondary text, leads, captions                                                 |
| `ink-subtle`    | `lichen-600` #56625a     | `lichen-400` #8a988c     | Hints, metadata, placeholders                                                   |
| `line`          | `plaster-300` #d4c7ad    | `forest-800` #1c3528     | Hairlines and card borders (decoration)                                         |
| `line-strong`   | `plaster-500` #857d68    | `lichen-500` #6f7d72     | Borders of inputs, checkboxes, secondary buttons (3:1)                          |
| `accent`        | `forest-600` #2f5a41     | `bamboo-300` #e2cb7c     | Links, eyebrows, quiet buttons                                                  |
| `accent-strong` | `forest-800` #1c3528     | `bamboo-200` #eedfa9     | Links on hover                                                                  |
| `action`        | `forest-800` #1c3528     | `bamboo-300` #e2cb7c     | Fill of the primary button and of a ticked checkbox                             |
| `action-hover`  | `forest-700` #264a36     | `bamboo-200` #eedfa9     | Primary button on hover                                                         |
| `on-action`     | `plaster-50` #f7f3ea     | `forest-950` #0d1712     | Label on the primary button                                                     |
| `focus`         | `forest-800` #1c3528     | `bamboo-300` #e2cb7c     | Focus ring                                                                      |
| `focus-halo`    | `plaster-0` #fffdf8      | `forest-950` #0d1712     | Halo around the focus ring                                                      |
| `info`          | `dusk-700` #3b3558       | `dusk-200` #cbc3da       | Information text and icon; the "Ask us" tone                                    |
| `info-soft`     | `dusk-100` #e9e5f0       | `dusk-800` #262640       | Ground of information notices and badges                                        |
| `success`       | `forest-700` #264a36     | `forest-200` #c6d9cd     | Success text and icon                                                           |
| `success-soft`  | `forest-100` #e3ede6     | `forest-800` #1c3528     | Ground of success notices and badges                                            |
| `warning`       | `bamboo-800` #5a480c     | `bamboo-200` #eedfa9     | Warning text and icon                                                           |
| `warning-soft`  | `bamboo-100` #f7efd3     | `bamboo-900` #3a2f0a     | Ground of warning notices and badges                                            |
| `danger`        | `terracotta-700` #934429 | `terracotta-300` #e6a993 | Error text, invalid borders                                                     |
| `danger-soft`   | `terracotta-100` #f7e2d9 | `terracotta-900` #3a1c12 | Ground of error notices and badges                                              |
| `tile`          | `terracotta-600` #b0563a | `terracotta-500` #c66f52 | Roof-tile accents: the eave mark, list markers, caption rules (3:1, never text) |

Two more variables follow the surface but are not colour utilities: `--logo-ink` and
`--logo-accent` (the logo's two colours), and `--surface-glow` (the hover shadow of the primary
button: lamplight on night, a soft shadow on day).

### 2.3 Contrast, measured

Method: WCAG 2.x relative luminance, computed from the hex values by `contrastRatio()` in
`src/components/ui/tokens.ts`. Text needs 4.5:1; borders of controls, focus rings and graphics
need 3:1. All 88 surface pairs and the fixed pairs pass. The lowest text
ratio in the system is 5.32:1 (`ink-subtle` on `sunken`, day).

**Day surface**

| Foreground                   | Background                     | Ratio | Needs | Use                                                        |
| ---------------------------- | ------------------------------ | ----- | ----- | ---------------------------------------------------------- |
| `ink` (forest-950)           | `ground` (plaster-50)          | 16.51 | 4.5   | Body text and headings                                     |
| `ink` (forest-950)           | `raised` (plaster-0)           | 17.99 | 4.5   | Body text and headings                                     |
| `ink` (forest-950)           | `sunken` (plaster-100)         | 15.25 | 4.5   | Body text and headings                                     |
| `ink-muted` (lichen-700)     | `ground` (plaster-50)          | 8.05  | 4.5   | Secondary text, leads, captions                            |
| `ink-muted` (lichen-700)     | `raised` (plaster-0)           | 8.77  | 4.5   | Secondary text, leads, captions                            |
| `ink-muted` (lichen-700)     | `sunken` (plaster-100)         | 7.43  | 4.5   | Secondary text, leads, captions                            |
| `ink-subtle` (lichen-600)    | `ground` (plaster-50)          | 5.76  | 4.5   | Hints, metadata, placeholder text                          |
| `ink-subtle` (lichen-600)    | `raised` (plaster-0)           | 6.28  | 4.5   | Hints, metadata, placeholder text                          |
| `ink-subtle` (lichen-600)    | `sunken` (plaster-100)         | 5.32  | 4.5   | Hints, metadata, placeholder text                          |
| `accent` (forest-600)        | `ground` (plaster-50)          | 7.13  | 4.5   | Links, eyebrows, quiet buttons                             |
| `accent` (forest-600)        | `raised` (plaster-0)           | 7.77  | 4.5   | Links, eyebrows, quiet buttons                             |
| `accent` (forest-600)        | `sunken` (plaster-100)         | 6.58  | 4.5   | Links, eyebrows, quiet buttons                             |
| `accent-strong` (forest-800) | `ground` (plaster-50)          | 11.93 | 4.5   | Links on hover                                             |
| `accent-strong` (forest-800) | `raised` (plaster-0)           | 13.00 | 4.5   | Links on hover                                             |
| `accent-strong` (forest-800) | `sunken` (plaster-100)         | 11.02 | 4.5   | Links on hover                                             |
| `info` (dusk-700)            | `ground` (plaster-50)          | 10.33 | 4.5   | Information text                                           |
| `info` (dusk-700)            | `raised` (plaster-0)           | 11.25 | 4.5   | Information text                                           |
| `info` (dusk-700)            | `sunken` (plaster-100)         | 9.54  | 4.5   | Information text                                           |
| `success` (forest-700)       | `ground` (plaster-50)          | 8.97  | 4.5   | Success text                                               |
| `success` (forest-700)       | `raised` (plaster-0)           | 9.77  | 4.5   | Success text                                               |
| `success` (forest-700)       | `sunken` (plaster-100)         | 8.28  | 4.5   | Success text                                               |
| `warning` (bamboo-800)       | `ground` (plaster-50)          | 8.01  | 4.5   | Warning text                                               |
| `warning` (bamboo-800)       | `raised` (plaster-0)           | 8.73  | 4.5   | Warning text                                               |
| `warning` (bamboo-800)       | `sunken` (plaster-100)         | 7.40  | 4.5   | Warning text                                               |
| `danger` (terracotta-700)    | `ground` (plaster-50)          | 6.12  | 4.5   | Error text under a field                                   |
| `danger` (terracotta-700)    | `raised` (plaster-0)           | 6.66  | 4.5   | Error text under a field                                   |
| `danger` (terracotta-700)    | `sunken` (plaster-100)         | 5.65  | 4.5   | Error text under a field                                   |
| `on-action` (plaster-50)     | `action` (forest-800)          | 11.93 | 4.5   | Primary button label                                       |
| `on-action` (plaster-50)     | `action-hover` (forest-700)    | 8.97  | 4.5   | Primary button label on hover                              |
| `info` (dusk-700)            | `info-soft` (dusk-100)         | 9.22  | 4.5   | Information notice and badge                               |
| `success` (forest-700)       | `success-soft` (forest-100)    | 8.28  | 4.5   | Success notice and badge                                   |
| `warning` (bamboo-800)       | `warning-soft` (bamboo-100)    | 7.71  | 4.5   | Warning notice and badge                                   |
| `danger` (terracotta-700)    | `danger-soft` (terracotta-100) | 5.43  | 4.5   | Error notice and badge                                     |
| `ink` (forest-950)           | `info-soft` (dusk-100)         | 14.74 | 4.5   | Body text inside an information notice                     |
| `ink` (forest-950)           | `success-soft` (forest-100)    | 15.26 | 4.5   | Body text inside a success notice                          |
| `ink` (forest-950)           | `warning-soft` (bamboo-100)    | 15.88 | 4.5   | Body text inside a warning notice                          |
| `ink` (forest-950)           | `danger-soft` (terracotta-100) | 14.66 | 4.5   | Body text inside an error notice                           |
| `line-strong` (plaster-500)  | `ground` (plaster-50)          | 3.70  | 3     | Border of inputs, checkboxes and secondary buttons         |
| `focus` (forest-800)         | `ground` (plaster-50)          | 11.93 | 3     | Focus ring                                                 |
| `tile` (terracotta-600)      | `ground` (plaster-50)          | 4.47  | 3     | Roof-tile accents: the eave mark, list markers, quote rule |
| `line-strong` (plaster-500)  | `raised` (plaster-0)           | 4.03  | 3     | Border of inputs, checkboxes and secondary buttons         |
| `focus` (forest-800)         | `raised` (plaster-0)           | 13.00 | 3     | Focus ring                                                 |
| `tile` (terracotta-600)      | `raised` (plaster-0)           | 4.87  | 3     | Roof-tile accents: the eave mark, list markers, quote rule |
| `focus` (forest-800)         | `focus-halo` (plaster-0)       | 13.00 | 3     | Focus ring against its own halo (over photographs)         |

**Night surface**

| Foreground                   | Background                     | Ratio | Needs | Use                                                        |
| ---------------------------- | ------------------------------ | ----- | ----- | ---------------------------------------------------------- |
| `ink` (plaster-50)           | `ground` (forest-950)          | 16.51 | 4.5   | Body text and headings                                     |
| `ink` (plaster-50)           | `raised` (forest-900)          | 14.77 | 4.5   | Body text and headings                                     |
| `ink` (plaster-50)           | `sunken` (forest-975)          | 17.28 | 4.5   | Body text and headings                                     |
| `ink-muted` (lichen-300)     | `ground` (forest-950)          | 9.93  | 4.5   | Secondary text, leads, captions                            |
| `ink-muted` (lichen-300)     | `raised` (forest-900)          | 8.88  | 4.5   | Secondary text, leads, captions                            |
| `ink-muted` (lichen-300)     | `sunken` (forest-975)          | 10.39 | 4.5   | Secondary text, leads, captions                            |
| `ink-subtle` (lichen-400)    | `ground` (forest-950)          | 6.05  | 4.5   | Hints, metadata, placeholder text                          |
| `ink-subtle` (lichen-400)    | `raised` (forest-900)          | 5.41  | 4.5   | Hints, metadata, placeholder text                          |
| `ink-subtle` (lichen-400)    | `sunken` (forest-975)          | 6.33  | 4.5   | Hints, metadata, placeholder text                          |
| `accent` (bamboo-300)        | `ground` (forest-950)          | 11.38 | 4.5   | Links, eyebrows, quiet buttons                             |
| `accent` (bamboo-300)        | `raised` (forest-900)          | 10.18 | 4.5   | Links, eyebrows, quiet buttons                             |
| `accent` (bamboo-300)        | `sunken` (forest-975)          | 11.91 | 4.5   | Links, eyebrows, quiet buttons                             |
| `accent-strong` (bamboo-200) | `ground` (forest-950)          | 13.73 | 4.5   | Links on hover                                             |
| `accent-strong` (bamboo-200) | `raised` (forest-900)          | 12.28 | 4.5   | Links on hover                                             |
| `accent-strong` (bamboo-200) | `sunken` (forest-975)          | 14.36 | 4.5   | Links on hover                                             |
| `info` (dusk-200)            | `ground` (forest-950)          | 10.76 | 4.5   | Information text                                           |
| `info` (dusk-200)            | `raised` (forest-900)          | 9.62  | 4.5   | Information text                                           |
| `info` (dusk-200)            | `sunken` (forest-975)          | 11.26 | 4.5   | Information text                                           |
| `success` (forest-200)       | `ground` (forest-950)          | 12.37 | 4.5   | Success text                                               |
| `success` (forest-200)       | `raised` (forest-900)          | 11.07 | 4.5   | Success text                                               |
| `success` (forest-200)       | `sunken` (forest-975)          | 12.94 | 4.5   | Success text                                               |
| `warning` (bamboo-200)       | `ground` (forest-950)          | 13.73 | 4.5   | Warning text                                               |
| `warning` (bamboo-200)       | `raised` (forest-900)          | 12.28 | 4.5   | Warning text                                               |
| `warning` (bamboo-200)       | `sunken` (forest-975)          | 14.36 | 4.5   | Warning text                                               |
| `danger` (terracotta-300)    | `ground` (forest-950)          | 9.11  | 4.5   | Error text under a field                                   |
| `danger` (terracotta-300)    | `raised` (forest-900)          | 8.15  | 4.5   | Error text under a field                                   |
| `danger` (terracotta-300)    | `sunken` (forest-975)          | 9.53  | 4.5   | Error text under a field                                   |
| `on-action` (forest-950)     | `action` (bamboo-300)          | 11.38 | 4.5   | Primary button label                                       |
| `on-action` (forest-950)     | `action-hover` (bamboo-200)    | 13.73 | 4.5   | Primary button label on hover                              |
| `info` (dusk-200)            | `info-soft` (dusk-800)         | 8.62  | 4.5   | Information notice and badge                               |
| `success` (forest-200)       | `success-soft` (forest-800)    | 8.94  | 4.5   | Success notice and badge                                   |
| `warning` (bamboo-200)       | `warning-soft` (bamboo-900)    | 9.91  | 4.5   | Warning notice and badge                                   |
| `danger` (terracotta-300)    | `danger-soft` (terracotta-900) | 7.72  | 4.5   | Error notice and badge                                     |
| `ink` (plaster-50)           | `info-soft` (dusk-800)         | 13.23 | 4.5   | Body text inside an information notice                     |
| `ink` (plaster-50)           | `success-soft` (forest-800)    | 11.93 | 4.5   | Body text inside a success notice                          |
| `ink` (plaster-50)           | `warning-soft` (bamboo-900)    | 11.92 | 4.5   | Body text inside a warning notice                          |
| `ink` (plaster-50)           | `danger-soft` (terracotta-900) | 14.00 | 4.5   | Body text inside an error notice                           |
| `line-strong` (lichen-500)   | `ground` (forest-950)          | 4.23  | 3     | Border of inputs, checkboxes and secondary buttons         |
| `focus` (bamboo-300)         | `ground` (forest-950)          | 11.38 | 3     | Focus ring                                                 |
| `tile` (terracotta-500)      | `ground` (forest-950)          | 5.05  | 3     | Roof-tile accents: the eave mark, list markers, quote rule |
| `line-strong` (lichen-500)   | `raised` (forest-900)          | 3.78  | 3     | Border of inputs, checkboxes and secondary buttons         |
| `focus` (bamboo-300)         | `raised` (forest-900)          | 10.18 | 3     | Focus ring                                                 |
| `tile` (terracotta-500)      | `raised` (forest-900)          | 4.51  | 3     | Roof-tile accents: the eave mark, list markers, quote rule |
| `focus` (bamboo-300)         | `focus-halo` (forest-950)      | 11.38 | 3     | Focus ring against its own halo (over photographs)         |

**Fixed pairs** (the same on every surface)

| Foreground   | Background       | Ratio | Needs | Use                                          |
| ------------ | ---------------- | ----- | ----- | -------------------------------------------- |
| `forest-950` | `bamboo-300`     | 11.38 | 4.5   | Selected text; skip link                     |
| `plaster-50` | `dusk-900`       | 15.47 | 4.5   | Text on the dusk band                        |
| `bamboo-300` | `dusk-900`       | 10.66 | 4.5   | Accent text on the dusk band                 |
| `plaster-50` | `terracotta-700` | 6.12  | 4.5   | Text on a roof-tile fill                     |
| `plaster-50` | `forest-950`     | 16.51 | 4.5   | Logo and navigation in the header and footer |
| `bamboo-300` | `forest-950`     | 11.38 | 4.5   | Logo sprig and "Homestay" on night           |
| `bamboo-700` | `plaster-50`     | 6.03  | 4.5   | Logo sprig and "Homestay" on day             |
| `bamboo-700` | `plaster-200`    | 4.91  | 4.5   | Bamboo text on paving stone                  |

**Text over a tint.** The enquire band lays a dusk wash and a warm wash over forest-950. At the
strongest point of each wash the ground is about `#2c3036` and `#272118`: plaster-50 measures
11.98 and 14.40, `ink-muted` 7.20 and 8.66, bamboo-300 8.25 and 9.92.

**Text over photographs** cannot be measured ahead of time. The header over a hero sits on a
shade of forest-975 at 66 % that fades out below it. Scenes that put words on a photograph must
add their own shade and keep the words off windows and lamps (see the motion notes in
`docs/source/PHOTO_CATALOG.md`).

### 2.4 Rules for colour

- Use semantic colours in components and pages. Reach for a palette colour only for a fixed
  moment of identity (the dusk band, a terracotta rule) and check the pair.
- `terracotta-600`, the roof tile, is 4.47:1 on plaster-50: an accent for rules and marks, **not
  a text colour**. Text in that hue is `terracotta-700` (`text-danger` on day).
- `bamboo-500` and lighter are for night. On day, bamboo text is `bamboo-700` or darker.
- `dusk` is the information tone and the tone of "Ask us". It is never used for errors.
- Status is never carried by colour alone: every badge and notice has words, and notices have an
  icon.

## 3. Type

### 3.1 Families

| Role    | Family            | File imported in `src/app/layout.tsx`                            | Axes used                                                                   |
| ------- | ----------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Display | Fraunces Variable | `@fontsource-variable/fraunces/full.css` (and `full-italic.css`) | weight 100 to 900, optical size 9 to 144 (automatic), SOFT at 50, WONK at 0 |
| Text    | Manrope Variable  | `@fontsource-variable/manrope`                                   | weight 200 to 800                                                           |

- Both are self-hosted from `node_modules`; no request leaves the site. They use
  `font-display: swap` with the fallback stacks in `--font-display` and `--font-sans`.
- `full.css` is the only Fraunces file with both the optical-size and the SOFT axis (121 KB for
  the Latin subset). The italic file (150 KB) is downloaded only by a page that sets italics.
- Optical size is left to the browser (`font-optical-sizing: auto`): large headings get the
  finer display cut, small figures the sturdier text cut. Do not set `'opsz'` by hand.
- `font-display` (the utility) and every heading apply `'SOFT' 50, 'WONK' 0`.
- Figures in both families are lining figures. In columns of numbers (tables, the dashboard)
  add `tabular-nums` so the digits align.
- Manrope has no italic. `em`, `i` and `cite` switch to the Fraunces italic at weight 380;
  `font-synthesis: none` stops the browser from faking one.

### 3.2 Scale

Sizes from `base` up are fluid between a 360 px and a 1440 px viewport, written as
`clamp(rem, rem + vw, rem)` so they still follow the reader's own font size.

| Utility     | Size at 360 px | Size at 1440 px | Line height | Tracking        | Used for                                                  |
| ----------- | -------------- | --------------- | ----------- | --------------- | --------------------------------------------------------- |
| `text-6xl`  | 52 px          | 104 px          | 0.98        | -0.03em         | `Heading size="display"`: the name on a cinematic hero    |
| `text-5xl`  | 44 px          | 78 px           | 1.02        | -0.025em        | `Heading size="xl"`: the h1 of a page                     |
| `text-4xl`  | 36 px          | 56 px           | 1.08        | -0.02em         | `Heading size="lg"`: section headings                     |
| `text-3xl`  | 30 px          | 42 px           | 1.15        | -0.015em        | `Heading size="md"`, large stat figures                   |
| `text-2xl`  | 24 px          | 31 px           | 1.25        | -0.01em         | `Heading size="sm"`, footer tagline, dialog titles        |
| `text-xl`   | 20 px          | 24 px           | 1.4         | 0               | `Heading size="xs"`, card titles, fact values             |
| `text-lg`   | 18 px          | 20 px           | 1.6         | 0               | `Lead`                                                    |
| `text-base` | 16 px          | 17 px           | 1.65        | 0               | Body text                                                 |
| `text-sm`   | 14 px          | 14 px           | 1.55        | 0               | Interface text, buttons, navigation                       |
| `text-xs`   | 13 px          | 13 px           | 1.5         | 0               | Hints, captions, badges, the footer base                  |
| `text-2xs`  | 12 px          | 12 px           | 1.4         | 0.12em or 0.2em | Eyebrows and table headings only, in capitals, weight 700 |

Weights: display 370 to 440 (lighter as it grows); body 450 on day and 400 on night; labels and
buttons 650; eyebrows 700. `tracking-eyebrow` is 0.2em, `tracking-caps` 0.12em.

### 3.3 Rules for type

- Headings are written in sentence case. Capitals appear only as styling on eyebrows and table
  headings (`text-transform`), never typed.
- Choose a heading's `level` for the outline of the page and its `size` for the look.
- Nothing is set below 12 px, and 12 px only in spaced capitals.
- Inputs are 16 px so that iOS does not zoom the page on focus.
- Running text is at most about 68 characters wide (`Prose`, `shell-reading`).

## 4. Space, shape, depth and motion

| Token                                                            | Value                            | Utility                          | Use                                                             |
| ---------------------------------------------------------------- | -------------------------------- | -------------------------------- | --------------------------------------------------------------- |
| `--spacing`                                                      | 0.25rem                          | `p-4`, `gap-6` and so on         | The 4 px grid for everything small                              |
| `--spacing-gutter`                                               | 20 px to 48 px, fluid            | `px-gutter`                      | Page side margins (inside every `shell`)                        |
| `--spacing-section`                                              | 64 px to 144 px, fluid           | `section-y`, `py-section`        | Between chapters of a page                                      |
| `--spacing-section-sm`                                           | 40 px to 88 px, fluid            | `section-y-sm`, `py-section-sm`  | Between related blocks                                          |
| `--spacing-header`                                               | 68 px, 80 px from 1024 px        | `h-header`, `pt-header`          | Height of the header; also in `scroll-padding-top`              |
| `--container-reading`                                            | 44rem                            | `shell-reading`, `max-w-reading` | Running text                                                    |
| `--container-page`                                               | 76rem                            | `shell`, `max-w-page`            | The standard column                                             |
| `--container-wide`                                               | 92rem                            | `shell-wide`, `max-w-wide`       | Header, footer, photographs                                     |
| `--breakpoint-nav`                                               | 64rem                            | `nav:`                           | The inline navigation appears; below it the menu is a dialog    |
| `--radius-xs` to `--radius-xl`                                   | 2, 4, 8, 14, 24 px               | `rounded-xs` to `rounded-xl`     | Photographs 2; inputs 4; cards and notices 8; dialogs 14        |
| pill                                                             | 9999 px                          | `rounded-full`                   | Buttons, badges, tags                                           |
| `--shadow-sm`, `-md`, `-lg`                                      | forest-tinted                    | `shadow-sm` and so on            | Raised cards, dialogs                                           |
| `--shadow-lamp`                                                  | bamboo glow                      | `shadow-lamp`                    | Primary button on night, on hover                               |
| `--ease-walk`                                                    | `cubic-bezier(0.22, 1, 0.36, 1)` | `ease-walk`                      | The only easing curve; also the default of `transition`         |
| `--duration-quick`, `-base`, `-slow`, `-scene`                   | 160, 320, 640, 1200 ms           | `duration-quick` and so on       | Colour changes; panels; reveals; scene dissolves                |
| `--z-raised`, `-sticky`, `-header`, `-cinema`, `-toast`, `-skip` | 10, 30, 50, 70, 90, 100          | `z-header` and so on             | Layers, lowest to highest. Native dialogs sit above all of them |

The `shell` classes centre their content and add the gutter. Breakpoints are Tailwind's (`sm`
640, `md` 768, `lg` 1024, `xl` 1280, `2xl` 1536 px) plus `nav`.

**Motion safety.** Under `prefers-reduced-motion: reduce`, and under `html[data-motion='still']`
(the visitor's "Reduce motion" switch, rendered by the server from the `sh_motion` cookie), every
CSS transition and animation is cut to 0.01 ms and one iteration, delays are removed, smooth
scrolling is off and view transitions do not animate. End states still apply and `animationend`
still fires. New CSS needs no reduced-motion rule of its own; JavaScript-driven motion must ask
the motion provider.

## 5. Focus and touch

- One focus style for everything: a 2 px ring in `focus`, 2 px away from the element, wrapped
  in a 6 px halo of `focus-halo`. Ring and halo are opposite tones, so the ring shows on plaster,
  on forest and over photographs. Do not remove outlines; do not restyle focus per component.
- Targets are at least 44 px: buttons are 44, 48 or 56 px tall; navigation, footer and breadcrumb
  links have 44 px rows (36 px in the footer when a mouse is in use); a checkbox's whole row is
  its target.
- The skip link is the first stop on every page and jumps to `<main id="main">`. Every layout
  that does not use the site layout must render that element.
- `html` carries `lang="en-IN"`.
- A link in text is never told apart by colour alone. A bare `<a>` or `<Link>` (one with no
  class) is styled as a text link: accent colour and a thin underline. A link that carries a
  class (navigation, buttons, cards) styles itself. The `link` utility gives the text-link look
  to a link that also needs other classes.

## 6. Components

Import general components from `@/components/ui` and site blocks from their own files in
`@/components/site`. All are server components unless marked _client_. A `className` adds to a
component; a utility class always wins over the component's own style, because component styles
live in the `components` layer.

### 6.1 `@/components/ui`

| Component                     | What it is for                                                | Notes                                                                                                                                                                                                                                                                              |
| ----------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`                      | An action on the page                                         | `variant`: `primary` (one per view), `secondary`, `quiet`. `size`: `sm` 44, `md` 48, `lg` 56 px. `loading` shows a spinner, sets `aria-busy` and blocks presses; `loadingLabel` replaces the text. `type` defaults to `button`                                                     |
| `ButtonLink`                  | A link that looks like a button                               | Internal paths go through the router; `tel:`, `mailto:`, `https:` and `#` become plain anchors; `target="_blank"` gets `rel="noopener noreferrer"`                                                                                                                                 |
| `SubmitButton` _client_       | Submit button of a form that posts to a Server Action         | Shows `loading` while the form is pending (`useFormStatus`)                                                                                                                                                                                                                        |
| `buttonClassName()`           | Button classes for an element that cannot be either component |                                                                                                                                                                                                                                                                                    |
| `Container`                   | Centres content with the gutter                               | `size`: `reading`, `page`, `wide`                                                                                                                                                                                                                                                  |
| `Section`                     | A chapter of a page                                           | `surface`: `day` or `night`; `spacing`: `lg`, `sm`, `none`; `container` or `false` for edge-to-edge                                                                                                                                                                                |
| `Heading`                     | Any heading                                                   | `level` 1 to 4 sets the tag; `size` (`display`, `xl`, `lg`, `md`, `sm`, `xs`) sets the look                                                                                                                                                                                        |
| `Eyebrow`                     | The short label above a heading                               | Opens with the eave mark; `plain` hides it                                                                                                                                                                                                                                         |
| `Lead`                        | The opening paragraph                                         |                                                                                                                                                                                                                                                                                    |
| `Prose`                       | Running text on reading pages                                 | Styles the `h2` to `h4`, `p`, lists, links, `blockquote`, `hr` inside it                                                                                                                                                                                                           |
| `Card`                        | A panel                                                       | `tone`: `outline`, `raised`, `plain` (a rule only). `interactive` lifts on hover; put one link with the class `link-cover` inside so the whole card is one target                                                                                                                  |
| `Badge`                       | A status label                                                | `tone`: `neutral`, `accent`, `info`, `success`, `warning`, `error`. Always has words                                                                                                                                                                                               |
| `Tag`, `TagButton`            | A descriptive label; a filter that toggles                    | `TagButton` needs `pressed` and announces it with `aria-pressed`                                                                                                                                                                                                                   |
| `Stat`                        | One figure with its label                                     | For a row of them use `StatGrid`                                                                                                                                                                                                                                                   |
| `Notice`                      | A message set apart from the text                             | `tone`: `info`, `success`, `warning`, `error`. Set `live` only when it appears as the result of an action: it then becomes `role="status"`, or `role="alert"` for errors                                                                                                           |
| `Field`                       | Label, hint and error around one control                      | Generates the ids and passes `id`, `aria-describedby`, `aria-invalid`, `required` to its child: either one control element, or a function `(control) => ...` when the control is wrapped. The error sits in a live region. `error=""` means no error. `optional` adds "(optional)" |
| `Input`, `Textarea`, `Select` | Native controls with the house skin                           | `Select` takes `<option>` children                                                                                                                                                                                                                                                 |
| `DateField`                   | The browser's date input                                      | `min`, `max` and the value are `'YYYY-MM-DD'` strings; pass them from `src/lib/dates.ts`, never from `new Date()`                                                                                                                                                                  |
| `NumberStepper` _client_      | A whole number with minus and plus                            | `itemLabel` names the buttons ("One more: adults"). It is a real number input: it posts with the form and works before the page is interactive                                                                                                                                     |
| `Checkbox`                    | A checkbox with its label, hint and error                     | The whole row is the target. The label may contain a link                                                                                                                                                                                                                          |
| `Dialog` _client_             | A modal                                                       | Native `<dialog>`: focus is trapped, the page behind is inert, Escape closes, focus returns to the opener. Controlled: `open`, `onClose`. `footer` for the actions; `dismissOnBackdrop={false}` for forms                                                                          |
| `DialogDisclosure` _client_   | A button and the dialog it opens                              | For server-rendered pages. Needs JavaScript, so nothing essential may live only inside it                                                                                                                                                                                          |
| `Table`                       | A data table                                                  | `columns` with `header` and `cell(row)`; `rowHeader` marks the naming column; `align="end"` for numbers. Below 768 px each row becomes a card and each cell a labelled line. `stack={false}` scrolls sideways instead                                                              |
| `Pagination`                  | Links between pages of a list                                 | `page`, `pageCount`, `hrefFor(page)`. Renders nothing for a single page                                                                                                                                                                                                            |
| `Breadcrumbs`                 | The trail from the home page                                  | The last item is the current page and is not a link                                                                                                                                                                                                                                |
| `EmptyState`                  | What an empty list shows                                      | Say why it is empty and what to do next                                                                                                                                                                                                                                            |
| `Skeleton`                    | A placeholder for content on its way                          | `shape`: `block`, `text`, `circle`. Put `aria-busy` on the loading region                                                                                                                                                                                                          |
| `VisuallyHidden`              | Text for screen readers only                                  | Same as the `sr-only` class                                                                                                                                                                                                                                                        |
| `Spinner`, `EaveMark`         | The loading arc; the roof-line mark                           | Decorative                                                                                                                                                                                                                                                                         |

Utilities defined by the system: `surface-night`, `surface-day`, `shell`, `shell-reading`,
`shell-wide`, `section-y`, `section-y-sm`, `link` (an inline text link), `link-cover`,
`duration-*`, `z-*`. Balanced and pretty text wrapping are Tailwind's `text-balance` and
`text-pretty`; headings balance by default.

### 6.2 `@/components/site`

| Component              | File                | What it is for                                                                                                                                                                                                                                                                                            |
| ---------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SkipLink`             | `skip-link.tsx`     | Rendered once by the root layout                                                                                                                                                                                                                                                                          |
| `SiteHeader`           | `site-header.tsx`   | Logo, the navigation from `src/content/site.ts`, the Enquire button, the phone menu. See 6.3                                                                                                                                                                                                              |
| `SiteFooter`           | `site-footer.tsx`   | Address, phones as `tel:` links, email, navigation, the "Reduce motion" switch, "Licensed homestay", the privacy link, the year                                                                                                                                                                           |
| `Logo`                 | `logo.tsx`          | `variant`: `full` or `mark`. Size it by height (`className="h-10"`); in a flex column add `self-start`, or it stretches. `label` is its accessible name: inside a link, pass where the link goes ("Siri Homestay, home"); pass `""` when text beside it already names the homestay                        |
| `Photo`                | `photo.tsx`         | A photograph from the catalogue as `<picture>`: AVIF, WebP, JPEG fallback, fixed dimensions, blurred preview over its dominant colour, lazy unless `priority`. `fit` (`cover`, `contain`) fills a box that `className` sizes; `focus` keeps the photograph's focus point in view; `alt=""` for decoration |
| `PhotoFigure`          | `photo-figure.tsx`  | A photograph with its visible caption (the catalogue's unless `caption` is given). `aspect` crops around the focus point                                                                                                                                                                                  |
| `PageHero`             | `page-hero.tsx`     | The opening of a reading page: breadcrumbs, eyebrow, the h1, a lead, optionally one photograph and actions                                                                                                                                                                                                |
| `StatGrid`, `FactList` | `facts.tsx`         | The estate's numbers. They take `estateAtAGlance` and `estateFacts` from the content as they are. A fact with `status: 'B'` gets the "Ask us" badge                                                                                                                                                       |
| `AskUs`, `AskUsBadge`  | `ask-us.tsx`        | The standard presentation of status-B items: a badge on the item, and one note per page that says "ask us when you enquire"                                                                                                                                                                               |
| `ContactBlock`         | `contact-block.tsx` | Phones, email, optionally the address. The WhatsApp button appears only when `site.contact.whatsapp` is set                                                                                                                                                                                               |
| `EnquireBand`          | `enquire-band.tsx`  | The closing call to action. Its default line says availability is confirmed by reply; never replace it with a claim that dates are free                                                                                                                                                                   |
| `JsonLd`               | `json-ld.tsx`       | Structured data. The one reviewed use of `dangerouslySetInnerHTML`                                                                                                                                                                                                                                        |
| `EmailLink`            | `email-link.tsx`    | A `mailto:` link that wraps before the "@"                                                                                                                                                                                                                                                                |
| `ErrorScreen`          | `error-screen.tsx`  | The screen of `error.tsx` and `global-error.tsx`. Preview at `/lab/design/error-screen`                                                                                                                                                                                                                   |

### 6.3 The header and the frame

`src/app/(site)/layout.tsx` wraps every public page in `<div class="site-frame">` with the header,
`<main id="main">` and the footer as direct children. `not-found.tsx` does the same.

- **Solid** is the default: forest-950, sticky at the top, 68 px tall (80 px from 1024 px).
- **Over a hero:** a page whose first element spreads `HEADER_OVERLAY` (exported from
  `site-header.tsx`; it adds `data-header-overlay`) slides up under the header. The header is
  then clear, with a soft shade behind it, and turns solid once the page has scrolled 24 px.
  The switch is pure CSS (`:has()`), so nothing shifts when the page loads. Without JavaScript the
  header cannot turn solid, so it stays with the hero and scrolls away.

  ```tsx
  import { HEADER_OVERLAY } from '@/components/site/site-header';

  <section {...HEADER_OVERLAY} className="surface-night relative min-h-dvh">
    ...
  </section>;
  ```

- **Current page:** the link of the current page carries `aria-current="page"`, and the link of
  its section `aria-current="true"` (on `/stay/timber-room`, "Stay"). The roof line is drawn under
  it.
- **Phones and tablets (below 1024 px):** the links move into a full-screen menu. It is a modal
  `<dialog>`: focus starts on Close and cannot leave, Escape closes it, focus returns to the Menu
  button, and following any link closes it. Before the page is interactive, and without
  JavaScript, the Menu button is a link to the panel and CSS shows the panel while it is the
  target of the address, so the navigation always works.
- Below 360 px the header shows the mark instead of the full logo.

## 7. The logo

**Status: a redraw awaiting the client's approval.** It is used across the site so that the
identity can be judged in place; the site itself does not say so.

The existing logo (`assets-src/brand/logo-2016.jpg`, 106 px wide) has a green roof with an
upturned eave, a leaf-and-branch motif beneath it, "SIRI" in heavy olive-gold capitals and
"homestay" in green script. It is too small to reuse, so the idea was redrawn:

- **The roof** is one line: up to the ridge, down the far slope, and the eave turning up at its
  end. The low, wide pitch is that of the villas' gables in the photographs.
- **The sprig** stands under the roof where the old motif was: a stem and three leaves, one at
  the tip and one to each side at different heights, as leaves grow on a twig. It stays legible
  down to 24 px, where the old motif would be a blot.
- **"Siri"** is set in Fraunces (weight 420, optical size 60, SOFT 60), in lower case with a
  capital, warmer than the old block capitals. **"HOMESTAY"** is set in Manrope capitals at
  weight 650, spaced 0.35em, replacing the script.
- **Colour** keeps the old pairing of green and gold. On day the roof and the name are
  forest-800 and the sprig and "Homestay" bamboo-700. On night they are plaster-50 and
  bamboo-300. The component reads `--logo-ink` and `--logo-accent`, so it follows the surface.

Files: `src/components/site/logo.tsx` (the component), `logo-paths.ts` (the drawing, in a 48 by
48 box), `src/app/icon.svg` (the mark on a forest tile, for browser tabs; it repeats the paths by
hand) and `src/app/apple-icon.tsx` (the 180 px touch icon, generated from the same paths).

Use: the full logo is 130 by 48 units; size it by height, no smaller than 32 px. The mark alone
goes down to 24 px (16 px as the favicon). Keep clear space of half the mark's width around it.
The name and the descriptor are live text with their width pinned (`textLength`), so the lockup
holds while the fonts load. Once the client approves the drawing, the lettering should be
converted to outlines.

## 8. Metadata and structured data (`src/lib/seo`)

| Export                                                         | File          | Use                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `baseMetadata`                                                 | `metadata.ts` | Exported by the root layout: `metadataBase`, the title template `%s                                                                                                                                                                                                         | Siri Homestay`, the description, Open Graph and Twitter defaults |
| `pageMetadata({ title, description, path, imageId, noIndex })` | `metadata.ts` | Every page: `export const metadata = pageMetadata({ title: 'The estate', path: '/estate' })`. Sets the canonical address and complete social cards. `imageId` is a photograph that has a social image in the manifest (`ogImage()`); any other id falls back to the default |
| `lodgingBusinessJsonLd()`                                      | `json-ld.ts`  | The homestay as schema.org `LodgingBusiness`: name, address parts, first phone number, site address, two photographs, `numberOfRooms: 5`. Emitted once by the site layout                                                                                                   |
| `breadcrumbJsonLd(items)`                                      | `json-ld.ts`  | A page's trail; render it with `<JsonLd data={...} />`                                                                                                                                                                                                                      |
| `siteUrl()`, `absoluteUrl(path)`                               | `site-url.ts` | The public origin from `NEXT_PUBLIC_SITE_URL`. Safe in client code (it does not import `src/lib/env.ts`)                                                                                                                                                                    |
| `publicRoutes`, `disallowedPaths`                              | `routes.ts`   | Feed `sitemap.ts` and `robots.ts`. Add a new public page to `publicRoutes`                                                                                                                                                                                                  |

- Metadata merges shallowly: a page that sets only part of `openGraph` loses the image and the
  site name. Always build page metadata with `pageMetadata`.
- A layout below the root must not export a plain `title`: it would end the title template for
  every page under it.
- `robots.txt` disallows `/admin`, `/api` and `/lab`. The sitemap lists the public pages and the
  three room journeys, and leaves out `/enquire/sent`.
- The structured data states only status-A facts. Do not add prices, ratings, check-in times,
  amenities, an email address or coordinates until `docs/source/PROPERTY_FACTS.md` confirms
  them; the test lists the forbidden fields.

## 9. Do and do not

**Do**

- Build pages from `Section`, `Heading`, `Eyebrow`, `Lead`, `Prose` and the site blocks, and let
  the surface classes do the colouring.
- Use one primary button per view. On the public site that is nearly always "Enquire".
- Mark status-B items with `AskUsBadge` and explain once per page with `AskUs`.
- Show photographs through `Photo` or `PhotoFigure` only, with a caption wherever the photograph
  is evidence for a statement.
- Give every field a `Field` with a visible label, and write errors that say what is wrong and
  how to put it right.
- Check a new colour pair with `contrastRatio()` and add it to `tokens.ts` so the test guards it.

**Do not**

- Use a colour, radius, shadow or easing that is not a token, or a hex value in a component.
- Put text on `terracotta-600`, or bamboo text lighter than `bamboo-700` on a day surface.
- Type headings in capitals or title case, or add exclamation marks.
- Set text over a photograph without a shade, or over a window or a lamp.
- Add bouncing, spring or elastic motion, or a second easing curve.
- Hide focus, shrink a target below 44 px, or rely on colour alone for a state.
- Use `dangerouslySetInnerHTML` (the lint rule forbids it; `JsonLd` is the one reviewed
  exception), a font or script from another host, or stock imagery.
- Write `<img>` by hand: `Photo` exists so that every photograph has dimensions, modern formats
  and a text alternative.

## 10. Changing a token

1. Change the value in `src/app/globals.css` **and** in `src/components/ui/tokens.ts`.
2. Run `npm run test:unit`. The design tests compare the two files and re-measure every pair.
3. Look at `/lab/design` on a phone-sized and a desktop-sized window, on both surfaces.
4. Update the tables in this file (they are the output of the same measurements).

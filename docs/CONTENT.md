# Content: where the words live and how to change them

Every public sentence on the site is data in `src/content`. Pages render it; they do not write
their own facts. This file explains where each kind of text lives, how each fact records where
it came from, the rules for writing copy, and how to change a fact safely once the client
confirms it.

The source of truth for facts is `docs/source/PROPERTY_FACTS.md`. The source of truth for
photographs is `docs/source/PHOTO_CATALOG.md`. If a sentence cannot be traced to one of those
two files, it does not belong on the site.

## 1. Where each kind of text lives

| File                         | What it holds                                                                                                                                                                             | Rendered by                                             |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `src/content/site.ts`        | Name, tagline, address, phones, email, WhatsApp number (null until confirmed), maps search link, navigation                                                                               | Header, footer, `/contact`, metadata                    |
| `src/content/facts.ts`       | The provenance vocabulary (source codes, statuses), the ten estate facts, their grouping, the "estate at a glance" strip, the setting statements from the client's home page              | `/estate`, homepage                                     |
| `src/content/rooms.ts`       | The five-villa overview, the list of features visible in the room photographs, the "ask us when you enquire" list, the three room journeys, the extra interior view, the photography note | `/stay`, `/stay/[slug]`, homepage scene 5, enquiry form |
| `src/content/experiences.ts` | Food, things to do, evenings on the lawn, practical comforts                                                                                                                              | `/experiences`, homepage scenes 6 and 7                 |
| `src/content/location.ts`    | Address block, road sketch (nodes and roads), directions in words, maps link note, nearby places                                                                                          | `/location`, homepage scene 8                           |
| `src/content/policies.ts`    | Privacy notice for the enquiry form, consent wording, the "what we confirm in our reply" list                                                                                             | `/privacy`, `/enquire`, `/contact`                      |
| `src/content/home.ts`        | Words for the nine homepage scenes and the seven walk-through stops                                                                                                                       | `/`, `/explore`                                         |
| `src/content/confirm.ts`     | The list of points awaiting the client's confirmation                                                                                                                                     | `/admin/confirm` only. Never on a public page           |
| `src/content/media.meta.ts`  | Alt text and caption of each photograph (owned by the photograph pipeline)                                                                                                                | Every photograph                                        |

Main exports, by file:

- `facts.ts`: `SOURCE_CODES`, `FACT_STATUSES`, `sourceLabels`, `statusLabels`, `estateFacts`,
  `getEstateFact`, `estateFactGroups`, `estateAtAGlance`, `estateIntro`, `settingStatements`.
- `rooms.ts`: `roomSlugs`, `isRoomSlug`, `villasOverview`, `roomJourneys`, `getRoomJourney`,
  `extraInteriorViews`, `photographyNote`, `roomEnquiryNote`.
- `experiences.ts`: `experiencesIntro`, `askUsLabel`, `askUsNote`, `food`, `thingsToDo`,
  `lawnEvenings`, `practicalComforts`, `experienceSections`, `getExperienceSection`.
- `location.ts`: `locationIntro`, `address`, `roadSketch`, `directions`, `mapsLink`,
  `nearbyPlaces`, `getNearbyPlace`.
- `policies.ts`: `privacyNotice`, `getPrivacySection`, `enquiryConsentText`,
  `beforeYouBookIntro`, `beforeYouBook`.
- `home.ts`: `homeScenes`, `getHomeScene`, `exploreIntro`, `exploreStops`, `getExploreStop`.
- `confirm.ts`: `confirmIntro`, `confirmItems`, `getConfirmItem`, `confirmTopicLabels`.

Each module also exports the interfaces that describe its constants.

## 2. Provenance and status

Every public fact carries two fields, defined in `facts.ts` as the `Provenance` interface:

```ts
{ source: 'D', status: 'A', alsoIn: ['W-act'] }
```

`source` is one of the codes used in `PROPERTY_FACTS.md`:

| Code                  | Meaning                                                           |
| --------------------- | ----------------------------------------------------------------- |
| `D`                   | The owner's notes of 12 November 2026                             |
| `P26`                 | Phone photographs supplied on 12 November 2026                    |
| `P16`                 | Professional photographs from sirihomestay.in, uploaded in 2016   |
| `W-home`, `W-contact` | Home and contact pages of sirihomestay.in, edited in October 2026 |
| `W-act`               | Activities page, 2018                                             |
| `W-pkg`               | Packages page, 2022                                               |
| `W-attr`              | Local attractions page, 2018                                      |
| `W-map`               | Location graphic, 2016                                            |

`alsoIn` is optional and lists further sources that say or show the same thing.

`status` is `'A'` or `'B'`:

| Status | Meaning                                                                                                                             | How it is written                                                                              |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| A      | Stated by the owner in November 2026, visible in a supplied photograph, or on a page of the client's website edited in October 2026 | As a plain fact                                                                                |
| B      | On an older page of the client's website (2016 to 2022)                                                                             | Only as something to ask about: "Ask us about a campfire when you enquire." Never as a promise |

There is no `'C'` in the type. Status C rows of the facts file (third-party listings, the 2022
tariffs, fishing, bus-stand pick-up, older phone numbers) must not appear anywhere in
`src/content`, with one exception: `confirm.ts`, which is shown only in the owner's dashboard,
may mention that the 2022 tariffs are stored as unpublished drafts. It still states no amounts.

Pages can use the status to render differently. A status B item should show the `askUsLabel`
badge ("Ask us"), and a page that lists status B items should show `askUsNote` once.

Scenes in `home.ts` are sentences built from several facts, so instead of a single source they
carry `basis`, a list of the sources the words rest on. A scene with a status B entry in its
basis must contain "ask us" wording. The test checks this.

Text that describes how the website works (the privacy notice, "we reply with availability")
is not a property fact and carries no provenance. It must instead stay true to
`docs/ARCHITECTURE.md`.

## 3. Photographs in content

Content modules refer to photographs by their catalogue id as a plain string (`'timber-bed'`).
They do not import `@/content/media`, so content compiles on its own. Photograph ids live under
four keys only: `mediaId`, `mediaIds`, `hero` and `gallery`. The test collects every value under
those keys and checks that it exists in the manifest, so keep to those key names.

A photograph is evidence only for what it shows:

- A description of a room says what is visible and no more. The 2016 photographs are dated in
  `photographyNote`; never write "today" about them.
- Nothing supplied says which photograph belongs to which villa. The three room journeys have
  working titles, not villa names. Each has a `verification` block copied from the facts file
  (`sure`, `likely` or `partly`) that pages may show.
- A doorway photograph is the door of that room only where `doorway.match` is `'likely'` (the
  Garden Room). For the other two it is `'unconfirmed'`, and `doorway.note` says so in plain
  words.
- The Garden Room has no bathroom photograph: `bathroom.mediaIds` is empty and `bathroom.note`
  explains. The White Room's two bathroom photographs carry a note that they are bathrooms at
  the homestay, not established as that room's own.
- The pond has no photograph. It is text only.
- The dining photograph shows "a dining room". It is not captioned as the dining hall, because
  that link is not confirmed.

## 4. Copy rules

1. Nothing invented. No prices, guest capacities, bed sizes, air conditioning, Wi-Fi, distances
   in kilometres, reviews or awards. The only travel time is "about a 30-minute drive" for
   Bhadra Wildlife Sanctuary. The only heights are 1,930 m (Mullayanagiri) and 1,434 m
   (Kemmangundi). The lawn has no published size.
2. Indian English, warm, plain and exact, written for a guest deciding where to stay. "Enquire",
   "licence" (noun), "colour", "neighbouring".
3. Short sentences. Sentence case for headings.
4. No exclamation marks. No em dashes or en dashes: use commas, colons or full stops.
5. Not these words: nestled, hidden gem, unforgettable, luxury, world-class, paradise, escape.
6. Place names: "Joladal, Chikkamagaluru". Mention "Chikmagalur" where it helps people who
   search that spelling (the location page does). Road names as the location graphic prints
   them: Mallanduru Road, IG Road, Joladal Circle, Mallanduru Circle.
7. The homestay speaks as "we". The website is "this website".
8. Do not copy sentences from the old site. Rewrite their meaning cleanly.
9. The client's own name is not published. The contact person shown to guests comes from
   `site.ts`.

## 5. The test

`tests/unit/content/content.test.ts` walks every exported value of the content modules and
checks, among other things, that:

- every `status` is `'A'` or `'B'` and sits beside a known `source`;
- every list of public facts has provenance on every entry;
- every status B item is worded with "ask us";
- no forbidden word or pattern appears (rupee amounts, "km", "king", "luxury", "nestled",
  exclamation marks, em dashes, times of day, status C activities, third-party listing names);
- Wi-Fi and hot water are mentioned only inside `villasOverview.askWhenYouEnquire`;
- every photograph id exists in the manifest, and every doorway photograph has a `door` region;
- every photograph the manifest marks `peopleVisible` is listed in the consent question of
  `confirm.ts`;
- the three room slugs, heroes, doorways, galleries and verifications are as the facts file
  says;
- the road sketch stays inside its 0 to 100 box and keeps the layout of the client's graphic;
- the homepage has nine scenes and scene 2 carries "Five villas on 4.28 acres".

Run it with:

```
npx vitest run --project unit tests/unit/content/content.test.ts
```

When a forbidden pattern becomes a confirmed fact (for example a check-in time), change the
test in the same piece of work: narrow the pattern or add the one allowed path, as the Wi-Fi
check does. Do not delete a check to make a new sentence pass.

## 6. Changing a fact once the client confirms it

Always in this order:

1. **Record it in `docs/source/PROPERTY_FACTS.md`.** Add or edit the row with the value, the
   source (for an answer from the owner, `D` and the date) and the new status. Cross the point
   off the "To confirm" list.
2. **Change the content module**, with `source` and `status` on the new statement.
3. **Remove the interim wording**: the matching "ask us" item, and the matching item in
   `confirm.ts`.
4. **Update the test** where it pins the old state.
5. **Run** the content test, `npx tsc --noEmit`, `npx eslint <files>` and
   `npx prettier --write <files>`.

### Example: check-in and check-out times

1. Facts file: add a row under "Rooms" with the times, source `D` and date, status A.
2. `rooms.ts`: add a statement to `villasOverview.statements` with `source: 'D'`,
   `status: 'A'`, and remove the `times` item from `villasOverview.askWhenYouEnquire.items`.
3. `policies.ts`: reword the `times` entry of `beforeYouBook`, or remove it.
4. `confirm.ts`: narrow item `guests-tariff-times` to what is still open.
5. Dashboard: enter the times under Settings so `properties.check_in_time` and
   `check_out_time` hold them. The database is not the source for public pages.
6. Test: update the expected list of ask-us ids, and let the "time of day" pattern pass on the
   one path that now holds the times.

### Example: the WhatsApp number

1. Facts file: add the number to "Identity and contact", status A.
2. `site.ts`: set `contact.whatsapp` to the digits with country code and no plus sign, for
   example `'91XXXXXXXXXX'`. The site shows the WhatsApp button as soon as the value is not
   null.
3. `policies.ts`: add one sentence to the `technical` section saying that the WhatsApp link
   opens another service with its own privacy terms, as the maps link sentence does.
4. `confirm.ts`: update the `meanwhile` text of `contact-details`, or remove the item if the
   name, phones and email are confirmed too.

### Example: a status B activity is confirmed

Say the owner confirms that campfires are offered. In `experiences.ts`, change the `campfire`
item to `source: 'D'`, `status: 'A'`, `alsoIn: ['W-act']`, and rewrite the text as a fact
("We light a campfire on request."). Move `campfire` from the status B list to the status A
expectations in the test. If the owner says an activity is no longer offered, delete the item
and mark the row status C in the facts file.

### Other confirmations and where they land

| Point in `confirm.ts`    | When answered, change                                                                                                                                                 |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `photographs-to-villas`  | `rooms.ts`: titles, `verification`, `doorway.match` and notes, `bathroom` notes. Room names in the database seed. If slugs change, the routes and the test change too |
| `guests-tariff-times`    | `rooms.ts` statements and ask-us list. Published rates are entered in the dashboard; a public price also needs a new copy rule and test change                        |
| `contact-details`        | `site.ts`                                                                                                                                                             |
| `lawn-size`              | `facts.ts`: the `lawn` fact. The test forbids digits there until this is confirmed                                                                                    |
| `activities-and-wifi`    | `experiences.ts` item by item. For Wi-Fi, add a status A item and remove `wifi` from the ask-us list                                                                  |
| `house-rules`            | `policies.ts`: a new exported list, and the `house-rules` entry of `beforeYouBook`                                                                                    |
| `licence-number`         | `facts.ts`: the `licence` fact value or note                                                                                                                          |
| `photographs-needed`     | The photograph pipeline, then `mediaIds` on the matching facts (the `pond` fact first)                                                                                |
| `people-in-photographs`  | Nothing if consent is given. Otherwise the photograph pipeline crops, retouches or replaces them. Keep `mediaIds` in step with `peopleVisible` in `media.meta.ts`     |
| `map-pin`                | `site.ts` maps link, `location.ts` `mapsLink` label and note                                                                                                          |
| `dining-hall-photograph` | `facts.ts` `dining-hall` media caption, `experiences.ts` `dining-room` item                                                                                           |
| `alienation-wording`     | `facts.ts`: the `alienated-land` note                                                                                                                                 |
| `logo-approval`          | The identity files, not content                                                                                                                                       |

## 7. The road sketch

`roadSketch` in `location.ts` is the client's 2016 location graphic as data: named nodes with
positions in a 100 by 100 box (origin top left, y downwards) and roads as ordered lists of node
ids. Positions were measured from `assets-src/brand/location-map-2016.jpg` (pixel position
divided by 8). `labelSide` records where each label sits in the original.

The graphic has no scale, no compass and no distances, so the sketch has none either. Do not
add any. The directions in words say only what the graphic shows. When a map pin arrives, keep
the sketch and add the pin link beside it.

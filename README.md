<a href="https://layerwise.app" target="_blank"><img src="https://layerwise.app/powered-by.png" alt="Powered by Layerwise" width="174" height="28" /></a>

# Binwise

An inventory tracker for small teams that hold real stock: what there is, which shelf it's on, who moved it, and what to reorder.

- **One command box.** `take 4 chain-11`, `receive 20 tube-700`, `move 2 pump to B3`. It shows the count before and after, and Enter applies it.
- **Scan mode.** A phone camera reads item and bin labels. Two large buttons change the count, and the camera keeps looking.
- **Shelf map.** A plan of each location, filled by stock level. Searching lights up where an item sits.
- **Counts that explain themselves.** Click any number to see the movements that add up to it.

Open `/try` for the whole app with a made-up bicycle shop, Pedal & Post. It runs in the browser: no account, and nothing is sent to the server.

## Run it

```bash
pnpm install
pnpm db:migrate     # creates the local database
pnpm dev
```

In Layerwise the dev server already runs; use the preview. Before you commit:

```bash
pnpm check-types && pnpm lint && pnpm test && pnpm build
```

## Make it yours

| To change | Edit |
| --- | --- |
| Limits, invitation days, reorder days, units | `src/config.ts` |
| Sample shop: items, suppliers, shelves, people | `src/sample/pedal-and-post.ts` |
| Colors, fonts, corners, shadows | `src/styles/design-system.css` |
| Tables, fields, motion | `src/styles/app.css` |
| Name, description and share image for search | `src/lib/site.ts` |
| Landing page | `src/routes/index.tsx` |
| Emails | `src/core/emails.ts` |
| Logo | `public/logo.svg`, `public/logo.png`, the favicons in `public/`, and `src/components/Logo.tsx` |

### Replace a piece of sample data

1. Open `src/sample/pedal-and-post.ts` and find the line, for example `['CHAIN-11', 'Chain, 11-speed, 118 links', 'A2', 19.5, 15, 7, 10]`. The fields are SKU, name, shelf, unit cost, minimum, used per week, order multiple, then optionally the unit and the drawing.
2. Change it and save. The 90 days of movements, orders and counts are worked out again from this file by `src/sample/simulate.ts`.
3. Reload `/` or `/try`. A changed file replaces the copy kept in the browser, so the new data shows on the landing page and on every screen. Workspaces that already loaded the sample keep what they have.

The landing page's examples (`examples` in `src/routes/index.tsx`) and its printed label use the SKUs `CHAIN-11`, `TUBE-700` and `PUMP`. Change them there too if you rename one.

To give a sample item a photo, put a WebP file in `public/photos/items/` and add its SKU to `photos` in the same file. To give it another drawing, use a name from `src/components/Drawing.tsx`.

## How it works

```
src/core/      The rules: movements, orders, counts, commands, CSV, barcodes. No framework, no network.
src/server/    Runs src/core on D1, after checking the session and the role.
src/client/    What screens call: the server, or a database in the browser for try mode.
src/app/       The screens. A workspace and try mode use the same ones.
src/sample/    Pedal & Post.
tests/         The same rules on an in-memory SQLite.
```

- **Movements are the source of truth.** They are never edited or deleted. A mistake gets an opposite movement that points at the original. The level per item and bin is kept beside them, written in the same atomic step, and the tests rebuild it from the movements and compare.
- **Stock can't go below zero.** The database refuses it, so two people can't both take the last one.
- **Every change carries a request ID.** Sending it again after a dropped connection counts once.
- **Quantities are whole thousandths** (`2.5 m` is `2500`), and money is in cents.
- **Every server call checks membership and role** in `src/server/request.ts` and `src/core/context.ts`. Each method in `src/core/services/` names the lowest role that may use it.

| | Staff | Manager | Owner |
| --- | --- | --- | --- |
| Record movements, receive orders, count | Yes | Yes | Yes |
| Correct a movement | Their own | Any | Any |
| Items, shelves, suppliers, orders, posting counts, settings | | Yes | Yes |
| People, sample data, deleting the workspace | | | Yes |

**Reorder amounts** are: use per day over the last 90 days × (supplier's days to deliver + 14), plus the minimum, minus what's here and on order, rounded up to the pack size. The Reorder page shows that sum for every item.

### Days and time zones

**The workspace's time zone sets its calendar day**, for everyone in it, wherever they or the server are. A new workspace takes the time zone of its creator's browser, or UTC if that's unknown, and managers can change it in Settings. Try mode uses the visitor's browser time zone.

- **An order is late from the day after its expected date.** Due today is on time all day. Days late is the difference between the two calendar dates, never a number of hours. `daysLate` in `src/core/day.ts` is the only place this is worked out; Overview, the order list, the order page and the CSV export all show its result.
- **Expected dates are calendar dates** (`2026-12-25`), so changing the time zone doesn't move them. Marking an order as sent adds the supplier's days to deliver to today's date.
- **Things that happened are moments**, such as movements, counts and received orders. Screens show them in the workspace's time zone, including "Yesterday". Exports write them with its offset, like `2026-12-25T09:40:00+08:00`.
- **Invitations** work through the end of the seventh day after they're sent, and the daily email limits start again at midnight, both in the workspace's time zone.
- **The 90 days behind reorder amounts and the stock chart** are a rolling window of hours, not calendar days.

**Photos** are private files in Layerwise Storage, resized in the browser before upload. **Email** goes through Layerwise Email: invitations, and one low-stock notice per item until it recovers, to people who turned it on, at most 50 a day per workspace. In the local preview, email lands in Email → Local. **Camera frames** are read on the device by the browser's barcode reader, or by the bundled [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (MIT) where there is none, such as on iPhones.

To change a table, edit `src/db/schema.ts`, then run `pnpm db:generate --name what_changed` and `pnpm db:migrate`.

## Design

A parts catalog: white and cool pale gray, black ink, thin rules, square corners, dense tables. Safety orange marks only what needs action, always as black on orange. SKUs and counts are set in a narrow mono, everything else in a sharp grotesque. The part drawings are SVG line work made for this project.

### Fonts

Self-hosted in `src/styles/fonts/`, under the SIL Open Font License 1.1, with the license texts beside them.

- [Archivo](https://github.com/Omnibus-Type/Archivo) by Omnibus-Type
- Iosevka Charon Mono, based on [Iosevka](https://github.com/be5invis/Iosevka) by Renzhi Li

### Photos

In `public/photos/`. All were cropped and turned to a cool black and white; printed text on a tool pack in the workshop photo was painted over.

| File | Source | Author | License |
| --- | --- | --- | --- |
| `truing-stand-*.webp` | [Bicycle wheel truing stand](https://commons.wikimedia.org/wiki/File:Bicycle_wheel_truing_stand.jpg) | Foxtod | CC0 |
| `items/road-bike.webp` | [Black bicycle](https://burst.shopify.com/photos/black-bicycle) | Shopify Partners | CC0 |
| `items/leather-grip.webp` | [Silver bike bell](https://burst.shopify.com/photos/silver-bike-bell) | Shopify Partners | CC0 |
| `items/leather-saddle.webp` | [Bike seat on locked bike](https://burst.shopify.com/photos/bike-seat-on-locked-bike) | Shopify Partners | [Burst Some Rights Reserved](https://burst.shopify.com/licenses/shopify-some-rights-reserved) |
| `items/single-cog.webp` | [Bike wheel chain](https://burst.shopify.com/photos/bike-wheel-chain) | Osama Sidat | Burst Some Rights Reserved |
| `items/brass-bell.webp` | [Shiny bike bells](https://burst.shopify.com/photos/shiny-bike-bells) | Shopify Photos | Burst Some Rights Reserved |

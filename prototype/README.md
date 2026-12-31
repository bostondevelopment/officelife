# City of Boston Business

A 3D night map of Boston and Cambridge, with a first set of places in Waltham, Watertown, Newton, Lexington and Quincy. Company offices, hospitals, campuses, stadiums and museums stand on their real lots, with their logos above them and people going about their work.

## Run it
Needs Node 20.19 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:5178.

## What to try
- **Zoom in and out.** Signs lie flat on roofs up close, then lift off and grow as you pull away.
- **Click a building or campus.** Its lot lifts out of the ground and a panel shows employees, open jobs, a money figure, the leader, and more if you open it.
- **Scroll in close.** Outdoors: a ball game at Fenway, ambulances and patients at hospitals, students walking, playing soccer and sitting by the dorms. In the windows: bedsides, lectures, lab benches, dorm parties, gallery visitors.
- **People and Open jobs.** Every employer becomes a ball of lights, sized by its number.
- **Live trains.** Real MBTA trains, updated every 12 seconds.
- **Why no company?** Lights up 412 of the largest buildings that have no organization, each coloured by one of 10 reasons (homes, hotel, offices and labs, and so on). Click one for a card with the reason, year built, height and source.
- **Filters.** Industry, kind of connection, ownership, employees, founding year, revenue, market value, money raised, open jobs, connections and building size. Figures are drawn as a skyline with one lit window per organization: drag its handles to filter, click a window to open that organization, or show the figure as lights on the map. The first click shows only that item; more clicks add or remove. The address keeps the filters, so a link brings back the same view.
- **Pages.** Every organization and shared building has its own page: press Open full page in its panel. The live map stays as the picture at the top, and going back returns the camera to where it was. In a shared building you choose an organization first, or click its sign.
- **One map.** Drag from Boston to Waltham, or type in the search box: a city, organization, street or industry. Cities load as you get near and are dropped when you are far away.
- **Zoom far out.** Each covered city becomes a light with its name and number of organizations. Click one to fly in.
- **Addresses.** The address keeps your exact view (`?at=lat,lng,zoom,pitch,bearing`). Add `#fenway` or another site id to open a place directly, or `?territory=waltham` for a city.

## Where things are
| Path | What it holds |
|---|---|
| `atlas/` | All the data, one file per record. See [atlas/README.md](atlas/README.md) |
| `public/atlas/` | What the app loads. Made by the atlas tool; do not edit |
| `public/logos/` | One sign image per organization, 256 px high |
| `src/areas/` | Loads and drops cities as you move, and decides which city draws a building where two meet. `worker.js` prepares buildings off the main thread |
| `src/search/` | The search box: `match.js` finds and ranks, `index.js` draws |
| `src/overview/` | The lights that stand for cities when far out |
| `src/scene.js` | Lifting, signs, balls of lights |
| `src/life.js` | People outdoors, the ball game, soccer, ambulances, trees |
| `src/materials.js` | Windows and the silhouettes in them, glow, ground |
| `src/main.js` | Map, camera, buttons, tour |
| `src/panel.js` | The information panel |
| `src/pages/` | `render.js` holds the words and addresses of every page (used by the app and the build), `index.js` opens pages over the map |
| `public/share/` | The picture shown when a page's link is shared. Made by `npm run share`; do not edit |
| `vite.config.js` | Writes a file for each page, the sitemap and the public address |
| `tools/` | `share.mjs` makes the pictures, `check.mjs` tests every page in every city |
| `src/filters/` | `state.js` decides what is shown, `panel.js` draws the controls, `skyline.js` the chart, `profiles.json` holds ownership, market value and extra revenue with sources |
| `src/trains.js` | Live trains |

## Known limits
- Many of the 748 organizations have no employee or open-jobs count (`atlas.py coverage` lists them), because no reliable figure was found.
- Employee counts mix worldwide, Massachusetts and single-site figures. The panel says which. People mode uses the whole organization where it can.
- Some building heights are estimates. The site record says so in its notes.
- People, games, ambulances and window lights are decoration. The Fenway game is invented, not a live score. Figures are drawn larger than life so you can see them.
- Trees are placed where there is room, not where real trees stand. Every pitch is drawn as a soccer field, whatever sport it is really for.
- Some logos are soft; Boston Latin, Cambridge Health Alliance and Coverys are plain text.
- Streets load from OpenFreeMap and trains from the MBTA, so both need a connection.
- Logos belong to their owners. Check rights before publishing.

Data: Overture Maps, OpenStreetMap, MassGIS, MBTA. Every fact links to its own source.

## Connections

The Connections button opens the Connections tab of the one left-hand panel and draws lines of light between organizations that are linked: money, shared people, family tree, partners, clients and tools. Unlinked places flatten into the background. Point at a place to preview its links, click it to see only those, or ask how any two are connected.

- `src/connections/` holds the layer: `index.js` the behavior, `arcs.js` the lines, `data.json` the links it draws.
- `atlas/connections/` holds each research batch with its independent check. `build_links.py` keeps only checked links and writes `data.json`; `threads.json` lists the ready-made threads.
- Rebuild: `sh atlas/connections/rebuild.sh` (picks up every batch that has a `.check.json`)
- Links that ended stay in the data with `current: false` and are not drawn. The list is what could be sourced, never complete.

## Pages

Each page is a real file, such as `boston/ey/`, so links open directly, show a picture when shared, and can be found by search. Pages come from the atlas, so a new city or organization gets them with no extra work.

```bash
npm run share
```

Photographs new and changed places from the real map (needs Chrome). Run it after any change to the atlas.

```bash
npm run build && npm run check
```

Reads every page in every city, then walks through the one map (search, flights between cities, saved views, the view from far out), pages, shared buildings and sharing in a real browser, on a computer and a phone size.

- An organization with several addresses in a city has one main page; the others point search engines to it.
- A shared building's page is only a directory. Figures and connections belong to the organizations.
- If the site moves, change `SITE` in `vite.config.js`. Shared links and pictures are built from it.
- Renaming an organization changes its page address.

## Phone layout

Below 720px wide the menus become a tab bar at the bottom, and every panel becomes a sheet with a grip (`src/phone.css`, `src/sheets.js`): drag or tap it to resize, pull it down to close.

# Office Life

A 3D night map of Boston and Cambridge, with a first set of places in Waltham and Watertown. Company offices, hospitals, campuses, stadiums and museums stand on their real lots, with their logos above them and people going about their work.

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
- **Filters.** Industry, kind of connection, ownership, employees, founding year, revenue, market value, money raised, open jobs, connections and building size. The first click shows only that item; more clicks add or remove. The address keeps the filters, so a link brings back the same view.
- **Tour and Browse.** Add `#fenway` or another site id to the address to open a place directly.

## Where things are
| Path | What it holds |
|---|---|
| `atlas/` | All the data, one file per record. See [atlas/README.md](atlas/README.md) |
| `public/atlas/` | What the app loads. Made by the atlas tool; do not edit |
| `public/logos/` | One sign image per organization, 256 px high |
| `src/scene.js` | Lifting, signs, balls of lights |
| `src/life.js` | People outdoors, the ball game, soccer, ambulances, trees |
| `src/materials.js` | Windows and the silhouettes in them, glow, ground |
| `src/main.js` | Map, camera, buttons, tour |
| `src/panel.js` | The information panel |
| `src/filters/` | `state.js` decides what is shown, `panel.js` draws the controls, `profiles.json` holds ownership, market value and extra revenue with sources |
| `src/trains.js` | Live trains |

## Known limits
- Many of the 469 organizations have no employee or open-jobs count (`atlas.py coverage` lists them), because no reliable figure was found.
- Employee counts mix worldwide, Massachusetts and single-site figures. The panel says which. People mode uses the whole organization where it can.
- Some building heights are estimates. The site record says so in its notes.
- People, games, ambulances and window lights are decoration. The Fenway game is invented, not a live score. Figures are drawn larger than life so you can see them.
- Trees are placed where there is room, not where real trees stand. Every pitch is drawn as a soccer field, whatever sport it is really for.
- Some logos are soft; Boston Latin, Cambridge Health Alliance and Coverys are plain text.
- Streets load from OpenFreeMap and trains from the MBTA, so both need a connection.
- Logos belong to their owners. Check rights before publishing.

Data: Overture Maps, OpenStreetMap, MassGIS, MBTA. Every fact links to its own source.

## Connections

The Connections button draws lines of light between organizations that are linked: money, shared people, family tree, partners, clients and tools. Unlinked places flatten into the background. Point at a place to preview its links, click it to see only those, or ask how any two are connected.

- `src/connections/` holds the layer: `index.js` the behavior, `arcs.js` the lines, `data.json` the links it draws.
- `atlas/connections/` holds each research batch with its independent check. `build_links.py` keeps only checked links and writes `data.json`; `threads.json` lists the ready-made threads.
- Rebuild: `sh atlas/connections/rebuild.sh` (picks up every batch that has a `.check.json`)
- Links that ended stay in the data with `current: false` and are not drawn. The list is what could be sourced, never complete.

## Phone layout

Below 720px wide the menus become a tab bar at the bottom, and every panel becomes a sheet with a grip (`src/phone.css`, `src/sheets.js`): drag or tap it to resize, pull it down to close.

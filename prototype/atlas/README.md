# The atlas

Everything the map shows is a small record in this folder. Records point at each other by id, and the tool checks every link. Growing the map means adding records, not changing code.

| Record | Where | What it says |
|---|---|---|
| Territory | `territories/<id>/territory.json` | A city: its area, opening view, tour, parcel and transit services |
| Site | `territories/<id>/sites/<id>.json` | A place that lifts: which buildings or campus outline, address, lot |
| Organization | `orgs/<id>.json` | An employer: industries, logo, places, dated facts with sources, people, stories |
| Industry | `taxonomy/industries.json` | Name, color, usual activity |
| Site type | `taxonomy/site-types.json` | Office, hospital, campus, stadium and so on |
| Metric | `taxonomy/metrics.json` | What a number means and how it is shown |
| Activity | `taxonomy/activities.json` | What people do there, outdoors and in the windows |
| Cast | `taxonomy/casts.json` | What each kind of person looks like |

`schema/` holds the exact rules for each record. Run all commands from the `prototype` folder. They need [uv](https://docs.astral.sh/uv/).

## Who does what where
A place takes its activity from the first of these that names one: the site, its main organization, the site type, the industry. So a new hospital gets nurses and ambulances with no extra work, and one site can be different: Fenway sets `"activity": "ballgame"`.

An activity mixes casts by share, and picks from these building blocks:
- `windows`: office, hospital, classroom, lab, crowd, gallery
- `gather`: chat, circle, frisbee, class
- `pitches`: soccer
- `vehicles`: ambulance
- `game`: baseball. The site also needs `play` (home plate and the direction to second base) and the `field` feature

Recombining these is data only. A new building block, such as a hockey game, needs code in `src/life.js` or `src/materials.js`.

Walking routes are traced from real footpaths and around the buildings each time you run `shapes`.

## Add an organization
1. Put a sign image in `public/logos/`. Without one, the app draws the name.
2. Add `orgs/<id>.json`; copy a similar one. Each presence names a site as `boston:hubspot`.
3. Give every fact a source and a date. A figure for one state, city or site also needs `place`, so it never shows up in another city.
4. Run `uv run atlas/atlas.py compile`.

## Add a site
```bash
uv run atlas/atlas.py find boston "prudential"
```
Or look around a point with `near boston -71.08 42.347 80`. Copy the id into a new site record, add an organization that is based there, then run:
```bash
uv run atlas/atlas.py shapes boston
```
```bash
uv run atlas/atlas.py compile
```

## Add an industry, site type, metric, activity or cast
Add an entry to its file in `taxonomy/` and compile. A new industry gets its own filter button once an organization uses it.

## Add a city
```bash
uv run atlas/atlas.py new-territory providence Providence -71.4128 41.8240
```
Then `fetch providence`, add sites and presences, `shapes providence` and `compile`. A city picker appears once there are two. Building data covers the whole world.

- Parcel and transit services are optional. Without parcels, lots follow the building outline. The parcel reader expects an ArcGIS service and the train reader expects the MBTA's format; other formats need a small addition to the code.
- This was tested with a trial Providence and a tenth industry on 24 December 2026.

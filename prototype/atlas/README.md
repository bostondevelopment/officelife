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

## What stays off the map
Restaurants, cafes, bars, shops, shopping centers and food halls, however famous. Faneuil Hall Marketplace is the one exception, kept as a historic landmark. The map shows where organizations work, so a chain's corporate office belongs and its branches do not: Stop & Shop's headquarters, never a Stop & Shop store. `check` stops on a place whose `role` is a restaurant or shop, and an import leaves it out and says so. Makers that also have a taproom or a counter are filed by what they make.

## Good news only
The map celebrates a place. Every story, connection note, figure note and building note is positive: local lore, how a business began, a first, a record, what its building used to be. A little cheek is fine. Layoffs, firings, deaths, crime, losses, lawsuits, closures and departures stay off, however true, and so does dull filler such as leases and room counts. Figures stay current; only the bad news about them is left out.

`tone.json` lists the patterns that `check`, an import and the connection builder reject, in every city. A word list cannot judge tone, so read new lines too: `uv run atlas/atlas.py stories boston --since 2026-12-25` prints them (leave out the city or the date for all). Every story needs a source.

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
uv run atlas/atlas.py new-territory ID "Name" LNG LAT --tz America/Chicago --km 9 8
```
```bash
uv run atlas/atlas.py fetch ID
```
For a city in the same state as one we have, use `--like boston` instead of `--tz`; it copies the time zone, state and parcel service. Then add sites and presences, and run `shapes ID` and `compile`. It joins the one map, the search box and the far-out view by itself. Site ids must be unique across every city, because the address and search use them alone; `check` stops on a repeat. `compile` also writes `public/atlas/map.json`, the light list of every city's places, organizations and towns that search, filters and connections use before a city has loaded. Building data covers the whole world. Setup was tried on 25 December 2026 with a small town, two US cities in other states and a city in Ireland.

- Parcel and transit services are optional. Without parcels, lots follow the building outline. The parcel reader expects an ArcGIS service and the train reader expects the MBTA's format; other formats need a small addition to the code.

## Research in rounds
A round is a folder of research files and their independent checks in `drafts/ROUND/`, which git ignores.

| Command | What it does |
|---|---|
| `uv run atlas/survey.py rank CITY ROUND` | Lists the largest unexplained buildings with their tax records, split into beats |
| `uv run atlas/survey.py score CITY` | Compares a city's coverage with Boston's |
| `uv run atlas/missed.py offices CITY` | Lists well-known employers from anywhere with a workplace listed there that the map lacks |
| `uv run atlas/missed.py audit` | Lists organizations we researched that never reached the map, and names left out for weak proof |
| `uv run atlas/logos.py fetch ROUND` | Collects logo candidates; then `sheet` and `plates` |
| `uv run atlas/import_round.py CITY ROUND` | Trial import in a copy; add `--write` to do it for real |
| `uv run atlas/learn.py review CITY ROUND` | Shows what the round teaches: error rates, missing fields, new leads |
| `uv run atlas/learn.py owed` | Lists which cities still need a search because of something learned later |

Only items that a second check confirmed or corrected are imported.

`playbook.json` holds what the rounds have taught, and which lessons each city has been searched with. A new industry counts as a lesson, so every older city owes a search for it until it is marked done.

## Buildings with no company
Large buildings that no site claims are listed in `territories/<id>/plain.json`. The rules are in `schema/plain.schema.json`, and each `reason` is an id from `taxonomy/plain-reasons.json`.

Fields:
- `building` (required): the building id, starting with 8 hex characters
- `reason` (required): one reason id
- `why` (required): up to 170 characters
- `source` (required): an http or https link
- `basis` (required): `researched` if someone looked up who is there, or `tax-record` if the reason comes from the public parcel record
- `name`, `address`, `built` (year), `tenants`, `asOf`, `checked`: optional
- `height` (optional, metres): corrects a wrong map height, only where the open building data is clearly wrong

`shapes` makes the lit shell for each entry, and `compile` writes `public/atlas/<id>/plain.json`. A building drops out by itself once a site claims it.

`shapes` also uses the floor count for towers whose mapped height is too low: 6 to 40 floors, footprint under 4,000 square metres, and not one of our sites.

## State plans

We cover whole states in order. `rollout.py` divides a state into sections, places map areas over its jobs, and ranks them. `states/STATE/` holds:

| File | What it is |
|---|---|
| `profile.json` | This state's sources: job and population figures, parcel services and which counties each covers, what the use codes mean, where facts are proven, and local quirks |
| `adjust.json` | Judgment: names, moved towns, extra sections and score changes of up to 15 points, each with a reason |
| `plan.json`, `PLAN.md`, `map.svg` | Generated. The same data always gives the same plan. Do not edit |

Start a state with `rollout.py enter`, then `sources`, `parcels`, `plan`. Use `next` for the areas to do now and `find` to look up a town. An area counts as captured when it holds at least 60% of the organizations its jobs call for, measured against our fullest map (`states/benchmark.json`). Downloads are kept in `cache/`, outside git.

## After any change
Every organization and shared building also has a page with a share picture. After `compile`, run `npm run share`, then `npm run build && npm run check`. The check covers every city.

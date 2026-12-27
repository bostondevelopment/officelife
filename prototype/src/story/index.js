// The opening story: one industry at a time, every one of its buildings lit and named, ending at the filters.
// It borrows the tour's card. Text lives in the city's JSON file, each claim with the page it came from.
import boston from './boston.json';
import quincy from './quincy.json';
import k12 from './k12.json'; // grade and high schools stay on the map, but the tour never features them
const STORIES = { boston, quincy };
const $ = id => document.getElementById(id);

export function mountStory({ city, filters, data, frame, ready, panel, wires, address, finish, esc }) {
  let story = null, area = null, at = null, busy = false; // at: null when closed, else the chapter
  const open = () => at !== null, only = fn => { busy = true; fn(); busy = false; };

  function show(i) {
    at = i; ready(); const c = story.chapters[i];
    address(c.id); // each stop has its own link
    city.all = c.links ? false : area; // with lines on, only the connected stand out
    // every organization of the chapter in this city gets its sign; neighbouring towns get none
    only(() => { filters.held = new Set(k12); filters.reset(); for (const id of c.industries) filters.pick('industry', id); if (c.figure) filters.setRange(c.figure.id, c.figure.min, null); if (c.preset) { filters.read(new URLSearchParams(c.preset)); filters.changed(); } });
    only(() => wires(c.links ?? null)); // a stop about connections draws one organization's lines
    panel(c.figure ? 'figures' : c.preset ? 'views' : c.links ? 'ties' : null); // these stops open the filters on their own tab, so you can see what is set
    $('tour').hidden = false; document.body.classList.add('touring', 'story');
    $('tourText').innerHTML = `<small>${esc(story.title)}</small><b>${esc(c.title)}</b> ${esc(c.text)}`;
    $('tourStep').textContent = `${i + 1} of ${story.chapters.length}`;
    $('tourBack').hidden = !i; $('tourBack').disabled = false;
    $('tourNext').textContent = i === story.chapters.length - 1 ? 'Try the filters' : 'Next';
    $('tourEnd').textContent = i ? 'End tour' : 'Skip tour';
    // Framed last, once the card has its size.
    frame(data.orgs.filter(o => filters.passes(o)).flatMap(o => o.presences.map(p => data.sites[p.site])).filter(s => s.area === area), (innerHeight > innerWidth && c.uprightView) || c.view);
  }

  function hide() { at = null; address(null); city.all = false; $('tour').hidden = true; document.body.classList.remove('touring', 'story'); $('tourBack').hidden = false; $('tourEnd').textContent = 'End tour'; if (filters.held?.size) { filters.held = null; only(() => filters.changed()); } }
  /** Close the card and put the map back. */
  function end() { if (!open()) return null; hide(); panel(null); wires(null); only(() => filters.reset()); return area; } // names the city, so the map can settle there

  return {
    has: area => !!STORIES[area], isOpen: open, end,
    /** Which city's story holds the stop a shared link names. */
    areaOf: stop => Object.keys(STORIES).find(a => STORIES[a].chapters.some(c => c.id === stop)),
    /** Begin at the first stop, or at the one a shared link names. */
    start(id, stop) { story = STORIES[id]; area = id; if (!story) return false; show(Math.max(0, story.chapters.findIndex(c => c.id === stop))); return true; },
    next() {
      if (at < story.chapters.length - 1) show(at + 1);
      else if (story.chapters[at].figure) hide(); // the filters are already open on this one: hand them over as they are
      else finish(end());
    },
    back() { show(Math.max(0, at - 1)); },
    /** The visitor changed the filters themselves: step aside and leave their choice alone. */
    changed() { if (!busy && open()) hide(); },
  };
}

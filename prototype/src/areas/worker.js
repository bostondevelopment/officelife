// Reads an area's buildings and shapes them away from the page, so the map keeps moving while a city arrives.
import { arrays, unpack } from '../shapes.js';
import { background } from './ground.js';

onmessage = async ({ data: { id, url, frame, land } }) => {
  try {
    const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`);
    const mesh = arrays(background(unpack(await r.arrayBuffer(), frame.mid, frame.step), land));
    postMessage({ id, mesh }, Object.values(mesh).map(a => a.buffer));
  } catch (e) { postMessage({ id, error: String(e.message ?? e) }); }
};

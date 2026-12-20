// The street map the globe hands over to when you zoom in past it, drawn by Leaflet and
// loaded only when first needed. The tiles are Esri's free basemaps, which need no key or
// account: a satellite view with the roads and place names laid over it, or a street map,
// both down to single houses and naming places in English (Latin script) in most of the
// world, so a visitor can read Lahore after zooming in, not only لاہور.
const LIBRARY = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/';
const TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/{service}/MapServer/tile/{z}/{y}/{x}';
const ESRI = 'Powered by <a href="https://www.esri.com/">Esri</a>';
const LOOKS = {
  satellite: {
    services: ['World_Imagery', 'Reference/World_Transportation', 'Reference/World_Boundaries_and_Places'],
    credit: `${ESRI} · Esri, Maxar, Earthstar Geographics, HERE, Garmin, © OpenStreetMap contributors`,
    next: 'Show the street map',
  },
  map: {
    services: ['World_Street_Map'],
    credit: `${ESRI} · Esri, HERE, Garmin, USGS, © OpenStreetMap contributors`,
    next: 'Show the satellite view',
  },
};
const SAVED_LOOK = 'weather:map';
const DEEPEST = 18; // the deepest zoom that every one of these tile sets has everywhere
const LEAVE_AT = 4; // zooming out to here goes back to the globe

function load(tag, attributes) {
  return new Promise((resolve, reject) => {
    const node = Object.assign(document.createElement(tag), attributes);
    node.onload = resolve;
    node.onerror = () => reject(new Error('The street map did not load.'));
    document.head.append(node);
  });
}

export async function createStreets(container, { onPick, onLeave }) {
  if (!window.L) {
    await Promise.all([
      load('link', { rel: 'stylesheet', href: `${LIBRARY}leaflet.css` }),
      load('script', { src: `${LIBRARY}leaflet.js` }),
    ]);
  }
  const L = window.L;
  const box = document.createElement('div');
  box.className = 'streets';
  box.hidden = true;
  container.append(box);

  const map = L.map(box, { zoomControl: false, minZoom: LEAVE_AT, maxZoom: DEEPEST, worldCopyJump: true });
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.control.scale({ position: 'bottomleft' }).addTo(map);

  let shown = null;
  const Buttons = L.Control.extend({
    onAdd() {
      const bar = L.DomUtil.create('div', 'leaflet-bar streets-buttons');
      bar.innerHTML = `
        <a href="#" role="button" data-act="home" title="Back to the place shown" aria-label="Back to the place shown">◎</a>
        <a href="#" role="button" data-act="look"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M12 4 3.5 9 12 14l8.5-5L12 4Z"/><path d="m3.5 14 8.5 5 8.5-5"/></svg></a>
        <a href="#" role="button" data-act="globe" title="Back to the globe" aria-label="Back to the globe"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.9 5.2 3.9 8.5s-1.3 6.1-3.9 8.5M12 3.5c-2.6 2.4-3.9 5.2-3.9 8.5s1.3 6.1 3.9 8.5"/></svg></a>`;
      L.DomEvent.disableClickPropagation(bar);
      bar.addEventListener('click', (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (!act) return;
        e.preventDefault();
        if (act === 'globe') onLeave(map.getCenter().wrap());
        else if (act === 'look') setLook(look === 'satellite' ? 'map' : 'satellite');
        else if (shown) map.setView(shown, Math.max(map.getZoom(), 13));
      });
      return bar;
    },
  });
  new Buttons({ position: 'topright' }).addTo(map);

  // Satellite or street map, remembered for the next visit. Each look is a stack of tile
  // sets, the pictures at the bottom and the labels on top; only its first carries the credit.
  const stacks = {};
  let look = 'satellite';
  function setLook(name) {
    stacks[look]?.remove();
    look = name;
    stacks[name] ??= L.layerGroup(LOOKS[name].services.map((service, i) => L.tileLayer(TILES, {
      service, zIndex: i + 1, maxZoom: DEEPEST, maxNativeZoom: DEEPEST, attribution: i ? null : LOOKS[name].credit,
    })));
    stacks[name].addTo(map);
    box.dataset.look = name;
    const button = box.querySelector('[data-act="look"]');
    button.title = LOOKS[name].next;
    button.setAttribute('aria-label', LOOKS[name].next);
    try { localStorage.setItem(SAVED_LOOK, name); } catch { /* private mode */ }
  }
  let saved = null;
  try { saved = localStorage.getItem(SAVED_LOOK); } catch { /* private mode */ }
  setLook(Object.hasOwn(LOOKS, saved) ? saved : 'satellite');

  // The pin: the place's name and temperature over a dot, as on the globe.
  const pin = L.marker([0, 0], {
    icon: L.divIcon({ className: 'streets-pin', html: '<div><span class="globe-tag"></span><i></i></div>', iconSize: null }),
    interactive: false,
    keyboard: false,
  });
  const tagOf = () => pin.getElement()?.querySelector('.globe-tag');
  let label = '';
  pin.on('add', () => { const tag = tagOf(); if (tag) tag.textContent = label; });

  // A double click zooms; only a single click picks a spot, at the detail the map shows.
  let pending = 0;
  map.on('dblclick', () => clearTimeout(pending));
  map.on('click', (e) => {
    clearTimeout(pending);
    pending = setTimeout(() => {
      const round = (value) => Math.round(value * 1e4) / 1e4;
      onPick(round(e.latlng.lat), round(L.Util.wrapNum(e.latlng.lng, [-180, 180], true)), { detail: map.getZoom() });
    }, 250);
  });
  // Leaflet only follows the window's size; the card can change size on its own.
  new ResizeObserver(() => { if (!box.hidden) map.invalidateSize(); }).observe(box);
  map.on('zoomend', () => { if (!box.hidden && map.getZoom() <= LEAVE_AT) onLeave(map.getCenter().wrap()); });

  return {
    get open() { return !box.hidden; },
    show(latitude, longitude, zoom) {
      box.hidden = false;
      map.invalidateSize();
      map.setView([latitude, longitude], zoom, { animate: false });
    },
    hide() { box.hidden = true; },
    /** The pin on a place; brings it into view unless it was just clicked (follow false). */
    setPlace({ latitude, longitude }, text, follow = true) {
      const moved = !shown || shown[0] !== latitude || shown[1] !== longitude;
      shown = [latitude, longitude];
      pin.setLatLng(shown).addTo(map);
      if (text !== label || moved) { label = text; const tag = tagOf(); if (tag) tag.textContent = text; }
      if (moved && follow && !box.hidden && !map.getBounds().pad(-0.1).contains(shown)) {
        map.setView(shown, Math.max(map.getZoom(), 11));
      }
    },
  };
}

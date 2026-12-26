import {
  describeCode, formatTemperature, formatPrecipitation, windDirection, uvAdvice, summarise,
  dailyFromResponse, nextHours, forecastQuery, GEOCODE_URL, placeLabel, dewPoint, comfortLevel, rangeBar,
  formatWind, reverseQuery, placeFromReverse, formatDistance, rainOutlook, outlookText,
  airQuery, aqiLevel, moonPhase, pressureTrend, visibilityNote, feelsNote, sunProgress,
  validPlace, checkForecast,
} from './weather.js';
import { coordinateLabel, parseCoordinates } from './geo.js';
import { skyMood, conditionsAt, sunTimes } from './mood.js';
import { createCache, retryDelay } from './cache.js';
import { icon as draw } from './icons.js';
import { createPanels } from './panels.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// What this device saved last time, checked before use: storage outlives
// versions and can be edited by hand, and a bad value must not stop the page.
function savedPlace() {
  try { return validPlace(JSON.parse(load('weather:place') || 'null')); } catch { return null; }
}

const state = {
  unit: load('weather:unit') === 'f' ? 'f' : 'c',
  place: savedPlace(),
  data: null,
  air: null,
  airHourly: null,
  loadedAt: 0,
};
let globe = null;
let sky = null;
// An hour of the forecast shown in the sky instead of now: its local time, its
// conditions, and whether it was chosen (it stays) or only pointed at.
let preview = null;

function load(key) { try { return localStorage.getItem(key); } catch { return null; } }
function save(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode */ } }

const answers = createCache((() => { try { return localStorage; } catch { return null; } })());

// Waits out a busy service, unless the request is cancelled meanwhile.
function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new DOMException('Superseded', 'AbortError')); return; }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', cancel); resolve(); }, ms);
    function cancel() { clearTimeout(timer); reject(new DOMException('Superseded', 'AbortError')); }
    signal?.addEventListener('abort', cancel, { once: true });
  });
}

// A short wait is "busy". A long one is said plainly: Open-Meteo answers 429
// with a Retry-After of hours once a network has used its daily allowance.
function busyError(retryAfter) {
  const secs = Number(retryAfter);
  const spent = retryAfter != null && Number.isFinite(secs) && secs > 300;
  const err = new Error(spent ? 'The weather service has reached its daily limit for this network.' : 'The weather service is busy right now.');
  err.hint = spent ? 'Try again later, or from another network.' : 'Try again in a moment.';
  return err;
}

// Errors a person can act on; the raw ones ("Failed to fetch", a status code)
// go to the console instead of the page. A busy service (429, 503) is asked
// again after a short wait, at most twice.
async function getJson(url, { signal } = {}) {
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    const stop = () => controller.abort();
    signal?.addEventListener('abort', stop, { once: true });
    let wait = null;
    try {
      const response = await fetch(url, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      const busy = response.status === 429 || response.status === 503;
      const retryAfter = response.headers.get('Retry-After');
      wait = busy && attempt < 2 ? retryDelay(retryAfter, attempt) : null;
      if (wait == null) {
        if (busy) throw busyError(retryAfter);
        if (!response.ok) throw new Error(response.status >= 500 ? 'The weather service is having trouble right now.' : 'The weather service could not answer that request.');
        try { return await response.json(); } catch { throw new Error('The weather service sent an answer that could not be read.'); }
      }
    } catch (err) {
      if (signal?.aborted) throw err; // superseded by a newer request: not an error to show
      if (err?.name === 'AbortError') throw new Error('The weather service took too long to respond.');
      if (err instanceof TypeError) { console.warn(err); throw new Error(navigator.onLine === false ? 'You appear to be offline.' : 'Could not reach the weather service.'); }
      throw err;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', stop);
    }
    await pause(wait, signal);
  }
}

// The same, through the saved answers: a fresh one is used as is, and when the
// service cannot answer, a saved one stands in. `at` is when the answer was
// fetched, and `saved` marks a stand-in.
async function getJsonSaved(url, { signal } = {}) {
  const hit = answers.get(url);
  if (hit?.fresh) return { body: hit.body, at: hit.at, saved: false };
  try {
    const body = await getJson(url, { signal });
    answers.put(url, body);
    return { body, at: Date.now(), saved: false };
  } catch (err) {
    if (signal?.aborted || !hit) throw err;
    console.warn(`Using the answer saved at ${new Date(hit.at).toLocaleTimeString()}:`, err?.message);
    return { body: hit.body, at: hit.at, saved: true };
  }
}

async function search(query) {
  const url = `${GEOCODE_URL}?${new URLSearchParams({ name: query, count: '6', language: 'en', format: 'json' })}`;
  const { body } = await getJsonSaved(url);
  // only results the page can actually use
  return (Array.isArray(body?.results) ? body.results : []).map(validPlace).filter(Boolean);
}

let latestRequest = 0;
let inFlight = null;

async function show(raw) {
  const place = validPlace(raw);
  if (!place) throw new Error('That place has no usable coordinates.');
  const request = ++latestRequest;
  // A newer pick cancels the one still loading, so slow answers cannot pile up.
  inFlight?.abort();
  const controller = inFlight = new AbortController();
  $('error').textContent = '';
  setStatus(`Loading the forecast for ${placeLabel(place)}…`);
  let forecast, air;
  try {
    // Air quality is a separate service; without it the page simply has no air tile.
    [forecast, air] = await Promise.all([
      getJsonSaved(forecastQuery(place.latitude, place.longitude), { signal: controller.signal }),
      getJsonSaved(airQuery(place.latitude, place.longitude), { signal: controller.signal }).then((r) => r.body, () => null),
    ]);
  } catch (err) {
    if (controller.signal.aborted && request !== latestRequest) return;
    setStatus('');
    throw err;
  }
  // Answers can arrive out of order; a slow earlier one must not replace the place asked for last.
  if (request !== latestRequest) return;
  const data = forecast.body;
  // A saved forecast says its own time ("Updated 14:05"); the status line says why.
  setStatus(forecast.saved ? 'The weather service is busy, so this is the last forecast it sent. It will refresh on its own.' : '');
  const problem = checkForecast(data);
  if (problem) throw new Error(problem);

  // Only remember a place after its forecast has loaded successfully.
  state.place = place;
  save('weather:place', JSON.stringify(place));
  state.data = data;
  state.air = air?.current ?? null;
  state.airHourly = air?.hourly ?? null;
  // A saved answer counts from when it was fetched, so it is refreshed on time.
  state.loadedAt = forecast.at;
  render();
  $('spoken').textContent = `${placeLabel(place)}: ${summarise(data.current, state.unit)}`;
  if (place.unnamed) nameLater(place);
}

// A spot picked on the map, typed as coordinates or found by the browser gets a
// name from OpenStreetMap once its forecast is showing: at most one lookup a
// second, as Nominatim's usage policy asks, and only for the place still shown.
let lastLookup = 0;
let lookupTimer = 0;
/** Short progress messages for screen readers and sighted users alike. */
function setStatus(text) {
  const el = $('status');
  if (el) el.textContent = text;
}

function nameLater(place) {
  clearTimeout(lookupTimer);
  lookupTimer = setTimeout(async () => {
    lastLookup = Date.now();
    try {
      const found = placeFromReverse(await getJson(reverseQuery(place.latitude, place.longitude, place.detail)));
      if (!found || state.place !== place) return; // open water, or the page has moved on
      const named = validPlace({ ...place, ...found, unnamed: false });
      if (!named) return;
      state.place = named;
      save('weather:place', JSON.stringify(state.place));
      render();
    } catch { /* the coordinates stay as its name */ }
  }, Math.max(0, lastLookup + 1100 - Date.now()));
}

/** A point on the map, by its coordinates until it has a name. */
function spot(latitude, longitude, extra = {}) {
  return { name: coordinateLabel(latitude, longitude), latitude, longitude, unnamed: true, ...extra };
}

// Open-Meteo updates current conditions every 15 minutes. A tab left open, or
// brought back from the back/forward cache, reloads rather than show old "now".
const STALE_AFTER = 15 * 60 * 1000;
function refreshIfStale() {
  if (document.hidden || !state.data || Date.now() - state.loadedAt < STALE_AFTER) return;
  state.loadedAt = Date.now(); // one attempt at a time
  show(state.place).catch(fail);
}
document.addEventListener('visibilitychange', refreshIfStale);
window.addEventListener('pageshow', refreshIfStale);
setInterval(refreshIfStale, 60 * 1000);

/** The units button names the unit in use, whether or not a forecast has loaded yet. */
function showUnit() {
  $('units').textContent = state.unit === 'c' ? '°C' : '°F';
  $('units').ariaLabel = state.unit === 'c' ? '°C, switch to Fahrenheit' : '°F, switch to Celsius';
}

/** A local time from the forecast (such as 2026-12-12T21:00) as the instant it is there. */
function placeTime(local, data) {
  const at = Date.parse(`${local}:00Z`) - (data?.utc_offset_seconds ?? 0) * 1000;
  return Number.isFinite(at) ? new Date(at) : new Date();
}

function render() {
  const { data, place, unit } = state;
  if (!data) return;
  if (preview && !data.hourly?.time?.includes(preview.at)) { preview = null; $('skyAt').hidden = true; } // a new place, or that hour has gone
  const current = data.current;
  const days = dailyFromResponse(data.daily);
  const { icon } = describeCode(current.weather_code, current.is_day);
  // A clear night shows tonight's moon as it really is (full, half, crescent). With the 3D sky
  // the moon is in the sky itself, so this one is hidden (index.html): one moon, not two.
  const moonAge = (time) => moonPhase(placeTime(time, data)).age;
  $('nowIcon').innerHTML = draw(icon, { moonAge: moonAge(current.time), className: 'wx wx-hero' });
  $('nowPlace').textContent = placeLabel(place);
  $('nowRange').textContent = days[0] ? `H: ${formatTemperature(days[0].max, unit)}  L: ${formatTemperature(days[0].min, unit)}` : '';
  const outlook = rainOutlook(data.hourly, current.time);
  // Times are the place's own local time, which may not be the viewer's.
  $('updated').textContent = current.time ? `Updated ${current.time.slice(11, 16)} ${data.timezone_abbreviation ?? ''} local time` : '';

  $('hourly').innerHTML = nextHours(data.hourly, current.time, 24).map((hour) => `
    <div class="hour" data-at="${esc(hour.time)}" tabindex="0" role="button" aria-pressed="false" aria-label="${esc(`${hour.label}: ${describeCode(hour.code, hour.isDay).text}, ${formatTemperature(hour.temperature, unit)}${hour.rainChance ? `, ${hour.rainChance}% chance of precipitation` : ''}. Show this hour in the sky`)}">
      <div class="h">${esc(hour.label)}</div>
      <div class="i">${draw(describeCode(hour.code, hour.isDay).icon, { moonAge: moonAge(hour.time) })}</div>
      <div class="t">${formatTemperature(hour.temperature, unit)}</div>
      <div class="r">${hour.rainChance ? `${hour.rainChance}%` : ''}</div>
      <div class="p">${formatPrecipitation(hour.precipitation)}</div>
      ${hour.wind == null ? '' : `<div class="w" title="Wind from ${windDirection(hour.windDirection)}">${arrow(hour.windDirection)} ${esc(formatWind(hour.wind, unit))}</div>`}
    </div>`).join('');

  // missing figures are left out of the shared scale rather than turning it into NaN
  const lows = days.map((d) => d.min).filter(Number.isFinite), highs = days.map((d) => d.max).filter(Number.isFinite);
  const coldest = lows.length ? Math.min(...lows) : 0;
  const hottest = highs.length ? Math.max(...highs) : 1;
  $('daily').innerHTML = days.map((day, i) => {
    // Every bar is drawn on the same track, so bars compare across days.
    const { left, right } = Number.isFinite(day.min) && Number.isFinite(day.max) ? rangeBar(day.min, day.max, coldest, hottest) : { left: 0, right: 100 };
    return `
    <div class="day" data-at="${esc(day.date)}T13:00" tabindex="0" role="button" aria-pressed="false" aria-label="${esc(`${i === 0 ? 'Today' : day.weekday}: ${describeCode(day.code).text}, low ${formatTemperature(day.min, unit)}, high ${formatTemperature(day.max, unit)}${day.rainChance ? `, ${day.rainChance}% chance of precipitation` : ''}. Show this day's afternoon in the sky`)}">
      <span>${i === 0 ? 'Today' : esc(day.weekday)}${day.wind == null ? '' : `<small class="wind" title="Strongest wind${
        day.gusts == null ? '' : `, gusts to ${esc(formatWind(day.gusts, unit))}`}">${arrow(day.windDirection)} ${esc(formatWind(day.wind, unit))}</small>`}</span>
      <span class="ic" title="${esc(describeCode(day.code).text)}">${draw(describeCode(day.code).icon)}${
        day.rainChance ? `<small>${day.rainChance}%<span class="sr-only"> chance of precipitation</span></small>` : ''}${
        formatPrecipitation(day.precipitation) ? `<small class="mm">${formatPrecipitation(day.precipitation)}</small>` : ''}</span>
      <span class="range">
        <span class="lo">${formatTemperature(day.min, unit)}</span>
        <span class="track"><span class="bar" style="clip-path:inset(0 ${right}% 0 ${left}% round 3px)"></span></span>
      </span>
      <span class="hi">${formatTemperature(day.max, unit)}</span>
    </div>`;
  }).join('');

  $('tiles').innerHTML = tiles(data, days, outlook, unit);
  for (const id of ['current', 'hourlyCard', 'dailyCard', 'detailsCard']) $(id).hidden = false;
  panels.render();
  if (preview) showMoment(preview.x, preview.chosen); // marks the new cards, in the unit now in use
  else paintSky();

  $('globeCaption').textContent = caption(place, data);
  if (globe) {
    $('mapCard').hidden = false;
    globe.setPlace(place, `${place.name} · ${formatTemperature(current.temperature_2m, unit)}`);
  }
  document.title = `${formatTemperature(current.temperature_2m, unit)} ${placeLabel(place)} — Weather Now`;
}

/** The sky behind the page shows the weather here (or at the hour chosen): drawn in 3D
 *  when it can be, and as a gradient in the same mood (data-mood) when it cannot. */
function paintSky() {
  const { data } = state;
  if (!data) return;
  const conditions = preview?.conditions ?? liveConditions(data);
  const when = new Date(`${conditions.time}Z`);
  const phase = moonPhase(Number.isNaN(+when) ? new Date() : when);
  const mood = skyMood(conditions, { ...sunTimes(data.daily, conditions.time), latitude: state.place?.latitude, moonAge: phase.age });
  document.documentElement.dataset.mood = mood.night ? 'night' : mood.golden && mood.mood === 'clear' ? 'golden' : mood.mood;
  sky?.set(mood, phase);
}

/** The conditions now, at the minute: the forecast's current block keeps its 15-minute
 *  time, so the place's own clock moves the sun on between updates. */
function liveConditions(data) {
  const { current } = data;
  if (data.utc_offset_seconds == null || !current?.time) return current;
  const time = new Date(Date.now() + data.utc_offset_seconds * 1000).toISOString().slice(0, 16);
  // The clock is trusted only while it agrees with the forecast's own "now".
  const ahead = (Date.parse(`${time}Z`) - Date.parse(`${current.time}Z`)) / 60000;
  if (!(ahead > 0 && ahead < 90)) return current;
  const { sunrise, sunset } = sunTimes(data.daily, time);
  return { ...current, time, is_day: sunProgress(time, sunrise, sunset) == null ? 0 : 1 };
}
setInterval(() => { if (!preview && !document.hidden) paintSky(); }, 60 * 1000);

// Point at an hour of the strip or a day of the forecast, or tap it, and the sky shows
// that hour: the sun where it will be, and the clouds, rain, wind and warmth forecast.
function showHour(at, chosen) {
  showMoment(state.data?.hourly?.time?.indexOf(at) ?? -1, chosen);
}
/** The same for any moment, `x` hours into the forecast: the dial plays through the minutes between hours. */
function showMoment(x, chosen) {
  const { data, unit } = state;
  const conditions = x >= 0 ? conditionsAt(data?.hourly, x, data?.daily) : null;
  if (!conditions) return;
  preview = { at: data.hourly.time[Math.min(data.hourly.time.length - 1, Math.round(x))], x, chosen, conditions };
  const { icon, text } = describeCode(conditions.weather_code, conditions.is_day);
  const time = conditions.time;
  const weekday = new Date(`${time}:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  const moonAge = moonPhase(placeTime(time, data)).age;
  $('skyAt').innerHTML = `${draw(icon, { moonAge })}<span>${esc(weekday)} ${esc(time.slice(11, 16))} · ${esc(text)}, ${esc(formatTemperature(conditions.temperature_2m, unit))}</span><b>Back to now</b>`;
  $('skyAt').setAttribute('aria-live', panels.playing ? 'off' : 'polite'); // a screen reader is not read every ten minutes of a day being played
  $('skyAt').hidden = false;
  markPreview();
  paintSky();
}
function backToNow() {
  if (!preview) return;
  preview = null;
  $('skyAt').hidden = true;
  markPreview();
  paintSky();
}
function markPreview() {
  for (const el of document.querySelectorAll('.hour.on, .day.on')) { el.classList.remove('on'); el.setAttribute('aria-pressed', 'false'); }
  if (preview) for (const el of document.querySelectorAll('.hour, .day')) if (el.dataset.at === preview.at) { el.classList.add('on'); el.setAttribute('aria-pressed', 'true'); }
  panels.mark();
}
let leaving = 0;
let pressed = null;
for (const list of [$('hourly'), $('daily')]) {
  list.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse' || preview?.chosen) return;
    const at = e.target.closest('[data-at]')?.dataset.at;
    if (!at) return;
    clearTimeout(leaving);
    if (preview?.at !== at) showHour(at, false);
  });
  list.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && preview && !preview.chosen) leaving = setTimeout(backToNow, 300);
  });
  list.addEventListener('pointerdown', (e) => { pressed = { x: e.clientX, y: e.clientY }; });
  list.addEventListener('click', (e) => {
    const at = e.target.closest('[data-at]')?.dataset.at;
    // a drag or a swipe along the strip is not a choice
    if (!at || (pressed && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 8)) return;
    if (preview?.chosen && preview.at === at) backToNow();
    else { panels.stop(); showHour(at, true); }
  });
  // the same choice from the keyboard
  list.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const at = e.target.closest('[data-at]')?.dataset.at;
    if (!at) return;
    e.preventDefault();
    if (preview?.chosen && preview.at === at) backToNow();
    else showHour(at, true);
  });
}
$('skyAt').addEventListener('click', backToNow);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') backToNow(); });

/** A small arrow pointing the way the wind blows (it is named for where it comes from). */
function arrow(degrees) {
  return degrees == null ? '' : `<span class="arrow" style="transform:rotate(${Math.round(degrees) + 180}deg)" aria-hidden="true">↑</span>`;
}

/** One detail tile: a title with its icon, the figure, and an optional picture and note. */
function tile(icon, title, value, note = '', picture = '', moonAge) {
  return `<article class="tile"><h3>${draw(icon, { moonAge })}<span>${esc(title)}</span></h3>
    <div class="value">${esc(value)}</div>${picture}${note ? `<p>${esc(note)}</p>` : ''}</article>`;
}

/** The detail tiles, as on a phone's weather app: each figure with what it means. */
function tiles(data, days, outlook, unit) {
  const current = data.current;
  const today = days[0] ?? {};
  const out = [];

  // Air quality, when the air service answered.
  const aqi = state.air?.us_aqi;
  const air = aqiLevel(aqi);
  if (air) {
    out.push(tile('🫁', 'Air quality', `${Math.round(aqi)} · ${air.level}`, `${air.advice}${
      state.air.pm2_5 == null ? '' : ` PM2.5 ${Math.round(state.air.pm2_5)} µg/m³.`}`,
    `<div class="scale aqi"><i style="left:${Math.min(100, (aqi / 300) * 100)}%"></i></div>`));
  }

  const uvMax = data.daily?.uv_index_max?.[0];
  if (uvMax != null) {
    const uv = uvAdvice(uvMax);
    out.push(tile('☀️', 'UV index', `${Math.round(uvMax)} · ${uv.level[0].toUpperCase()}${uv.level.slice(1)}`, `Today's peak. ${uv.advice}`,
      `<div class="scale uv"><i style="left:${Math.min(100, (uvMax / 11) * 100)}%"></i></div>`));
  }

  const rise = data.daily?.sunrise?.[0];
  const set = data.daily?.sunset?.[0];
  if (rise && set) {
    const progress = sunProgress(current.time, rise, set);
    const before = current.time < rise;
    const next = progress != null ? ['Sunset', set] : before ? ['Sunrise', rise] : ['Sunrise', data.daily.sunrise[1] ?? rise];
    const x = 10 + (progress ?? (before ? 0 : 1)) * 140;
    const y = 70 - Math.sin(Math.PI * (progress ?? 0)) * 55;
    out.push(tile(progress != null ? '🌇' : '🌅', next[0], next[1].slice(11, 16),
      next[0] === 'Sunset' ? `Sunrise was ${rise.slice(11, 16)}.` : `Sunset ${set.slice(11, 16)}.`,
      `<svg class="sun" viewBox="0 0 160 80" aria-hidden="true"><path d="M10 70 Q80 -40 150 70" /><line x1="0" y1="70" x2="160" y2="70" />${
        progress == null ? '' : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6" />`}</svg>`));
  }

  const dir = current.wind_direction_10m;
  out.push(tile('💨', 'Wind', formatWind(current.wind_speed_10m, unit),
    `From the ${windDirection(dir)}${current.wind_gusts_10m == null ? '' : `, gusts to ${formatWind(current.wind_gusts_10m, unit)}`}.${
      today.gusts == null ? '' : ` Today's strongest gust ${formatWind(today.gusts, unit)}.`}`,
    dir == null ? '' : `<svg class="compass" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44" />
      <text x="50" y="16">N</text><text x="88" y="54">E</text><text x="50" y="92">S</text><text x="12" y="54">W</text>
      <g transform="rotate(${Math.round(dir) + 180} 50 50)"><path d="M50 18 L58 34 L50 30 L42 34 Z" /><line x1="50" y1="30" x2="50" y2="82" /></g></svg>`));

  out.push(tile('☔', 'Precipitation', `${formatPrecipitation(current.precipitation) || '0 mm'} now`,
    `${today.precipitation ? `${formatPrecipitation(today.precipitation)} expected today. ` : ''}${
      outlook.chance == null ? '' : `${outlook.chance}% chance this hour. `}${outlookText(outlook)}`));

  out.push(tile('🌡️', 'Feels like', formatTemperature(current.apparent_temperature, unit), feelsNote(current)));

  const dew = dewPoint(current.temperature_2m, current.relative_humidity_2m);
  out.push(tile('💧', 'Humidity', Number.isFinite(current.relative_humidity_2m) ? `${Math.round(current.relative_humidity_2m)}%` : '—',
    dew == null ? '' : `The dew point is ${formatTemperature(dew, unit)}: ${comfortLevel(dew)}.`));

  if (current.visibility != null) {
    out.push(tile('👁️', 'Visibility', formatDistance(current.visibility, unit), visibilityNote(current.visibility)));
  }
  if (current.pressure_msl != null) {
    const trend = pressureTrend(data.hourly, current.time);
    out.push(tile('🧭', 'Pressure', `${Math.round(current.pressure_msl)} hPa`, trend ? `${trend} over the next three hours.` : ''));
  }
  if (current.cloud_cover != null) {
    const c = current.cloud_cover;
    out.push(tile('☁️', 'Cloud cover', `${Math.round(c)}%`, c < 20 ? 'Mostly clear skies.' : c < 60 ? 'Some cloud about.' : c < 90 ? 'Mostly cloudy.' : 'Overcast.'));
  }

  const moon = moonPhase(placeTime(current.time, data));
  out.push(tile(moon.icon, 'Moon', moon.name, `${moon.lit}% lit.`, '', moon.age));
  return out.join('');
}

/** Where the forecast is for: name, coordinates, how sure the location is, and the elevation used. */
function caption(place, data) {
  const coords = coordinateLabel(place.latitude, place.longitude, 4);
  const parts = [place.unnamed && place.name === coordinateLabel(place.latitude, place.longitude) ? coords : `${placeLabel(place)} · ${coords}`];
  if (place.accuracy) parts.push(`located to ±${place.accuracy < 1000 ? `${Math.round(place.accuracy)} m` : `${Math.round(place.accuracy / 1000)} km`}`);
  if (Number.isFinite(data?.elevation)) parts.push(`elevation ${Math.round(data.elevation)} m`);
  return parts.join(' · ');
}

async function runSearch(query) {
  $('error').textContent = '';
  $('suggestions').hidden = true;
  const typed = parseCoordinates(query);
  if (typed) return show(spot(typed.latitude, typed.longitude)).catch(fail);
  try {
    const results = await search(query);
    if (!results.length) {
      $('error').textContent = `Nothing found for "${query.slice(0, 80)}". Check the spelling, add the country (e.g. "Paris, FR"), or type coordinates like 31.56, 74.35.`;
      return;
    }
    if (results.length === 1) return show(results[0]).catch(fail);
    $('suggestions').innerHTML = `<p class="sr-only" id="suggestHint">${results.length} places match. Pick one.</p>${results.map((place, i) =>
      `<button type="button" data-index="${i}">${esc(placeLabel(place))}</button>`).join('')}`;
    $('suggestions').hidden = false;
    $('suggestions').querySelector('button')?.focus();
    $('suggestions').querySelectorAll('button').forEach((button) => {
      button.addEventListener('click', () => {
        $('suggestions').hidden = true;
        $('place').value = results[Number(button.dataset.index)].name;
        show(results[Number(button.dataset.index)]).catch(fail);
      });
    });
  } catch (err) {
    fail(err);
  }
}

function fail(err) {
  if (err?.name === 'AbortError') return; // replaced by a newer request
  setStatus('');
  const message = String(err?.message || 'Something went wrong.');
  const hint = err?.hint || (/connection|offline|\breach\b/i.test(message) ? 'Check your connection and try again.' : 'Try again in a moment.');
  $('error').textContent = `${message} ${hint}`;
  // A pick that failed must not leave the marker on a spot whose weather is not shown.
  render();
}

// One search at a time: a double press or a held Enter used to send several.
let searching = false;
$('searchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const query = $('place').value.trim().slice(0, 120);
  if (!query || searching) return;
  searching = true;
  try { await runSearch(query); } finally { searching = false; }
});
$('suggestions').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { $('suggestions').hidden = true; $('place').focus(); }
});

$('units').addEventListener('click', () => {
  state.unit = state.unit === 'c' ? 'f' : 'c';
  save('weather:unit', state.unit);
  showUnit();
  render();
});
showUnit();

$('locate').addEventListener('click', () => {
  if (!navigator.geolocation) {
    $('error').textContent = 'This browser cannot share a location.';
    return;
  }
  $('error').textContent = 'Asking for your location…';
  navigator.geolocation.getCurrentPosition(
    async ({ coords }) => {
      try {
        // Three decimals is about 100 m: finer than any forecast grid, and no more precise than needed.
        const round = (value) => Math.round(value * 1000) / 1000;
        await show(spot(round(coords.latitude), round(coords.longitude), { name: 'Your location', accuracy: coords.accuracy }));
        // Without GPS a browser may only know the city, or less; say so rather than imply precision.
        $('error').textContent = coords.accuracy > 5000
          ? `Your browser could only place you to within about ${Math.round(coords.accuracy / 1000)} km. Search for your town for a closer forecast.`
          : '';
      } catch (err) { fail(err); }
    },
    (err) => {
      const messages = {
        1: 'Location permission was denied.',
        2: 'Your location could not be determined.',
        3: 'Location lookup timed out.',
      };
      $('error').textContent = messages[err.code] ?? 'Unable to determine your location.';
    },
    { enableHighAccuracy: true, maximumAge: 60000, timeout: 20000 },
  );
});

const panels = createPanels({
  state, load, save, getJson, getJsonSaved, showMoment, backToNow,
  go: (place) => { $('place').value = place.name; show(place).catch(fail); },
  preview: () => preview,
  temp: (c) => formatTemperature(c, state.unit),
  wind: (kmh) => formatWind(kmh, state.unit),
});

// The 3D map is an extra: it loads alongside the forecast, and if WebGL or the
// CDN is missing the card stays hidden and nothing else changes.
import('./globe.js')
  .then(({ createGlobe }) => createGlobe($('globe'), {
    onPick: (latitude, longitude, { name, country_code, detail }) => {
      // A city's name on the globe gives that city; anywhere else is named once its
      // forecast is in, as closely as the globe is zoomed.
      const place = name ? { name, country_code, latitude, longitude } : spot(latitude, longitude, { detail });
      // In the search box too, to four places (about 10 m), so "Copy link" shares this very spot.
      $('place').value = name ?? coordinateLabel(latitude, longitude, 4);
      $('globeCaption').textContent = `Loading the forecast for ${placeLabel(place)}…`;
      globe.setPlace(place, `${place.name} · …`, false);
      show(place).catch(fail);
    },
  }))
  .then((created) => { globe = created; render(); })
  .catch(() => {});

// The 3D world is an extra too: without WebGL the CSS gradient stays. Its camera climbs as
// the page scrolls, reaching the edge of space as the globe comes into view.
import('./sky.js')
  .then(({ createSky }) => {
    sky = createSky($('sky'), {
      flightEnd: () => ($('mapCard').hidden ? null : $('mapCard').getBoundingClientRect().top + scrollY - innerHeight * 0.15),
    });
    document.documentElement.classList.add('sky-3d');
    paintSky();
  })
  .catch((err) => { console.warn(err); $('sky').hidden = true; });

// Start with the last place, or Lahore on a first visit.
show(state.place ?? { name: 'Lahore', admin1: 'Punjab', country_code: 'PK', latitude: 31.558, longitude: 74.35 })
  .catch(fail);

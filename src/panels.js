// The parts of the page you do things with: the dial that plays the day through the sky,
// the 48-hour chart, "when to go out", "is this normal?", saved places and the skies of
// other cities. The rules behind them are in plan.js, usual.js, brief.js and chart.js,
// which are tested; this file only puts them on the page and listens.
import { describeCode, summarise, skiesQuery, skiesFromResponse, validPlace, countryName } from './weather.js';
import { ACTIVITIES, hoursAhead, bestWindows, scoreHour, describeWindow, mainObstacle, verdict } from './plan.js';
import { usualQueries, readYear, compareWithUsual, usualText, rankText, keptYears, keepYears } from './usual.js';
import { dayBrief } from './brief.js';
import { MEASURES, chartSvg, hourAt } from './chart.js';
import { icon as draw } from './icons.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

const HOURS = 48; // on the dial and in the chart
const PLAY_SECONDS = 15; // for the next 24 hours
const SAVED = 'weather:saved';
const USUAL = 'weather:usual:v2';

// Cities a long way apart in latitude and hour, so their skies seldom look alike.
const WORLD = [
  { name: 'Reykjavik', country_code: 'IS', latitude: 64.147, longitude: -21.942 },
  { name: 'Nairobi', country_code: 'KE', latitude: -1.286, longitude: 36.817 },
  { name: 'Tokyo', country_code: 'JP', latitude: 35.69, longitude: 139.692 },
  { name: 'New York', country_code: 'US', latitude: 40.714, longitude: -74.006 },
  { name: 'Sydney', country_code: 'AU', latitude: -33.868, longitude: 151.207 },
  { name: 'Ushuaia', country_code: 'AR', latitude: -54.807, longitude: -68.304 },
];
const same = (a, b) => a && b && Math.abs(a.latitude - b.latitude) < 0.02 && Math.abs(a.longitude - b.longitude) < 0.02;

export function createPanels({ state, load, save, getJson, getJsonSaved, go, showMoment, backToNow, preview, temp, wind }) {
  let hours = [];
  let first = 0; // where `hours` starts in the forecast's own hourly list
  let geometry = null;
  let measure = 'temperature';
  let activity = Object.hasOwn(ACTIVITIES, load('weather:activity') ?? '') ? load('weather:activity') : 'walk';
  let saved = [];
  let playing = 0;

  const degrees = (c) => temp(c).replace(/[CF]$/, '');
  const at = (i) => hours[i]?.time;
  const dayName = (time) => {
    const today = state.data.current.time.slice(0, 10);
    const date = time.slice(0, 10);
    if (date === today) return 'Today';
    const next = new Date(Date.parse(`${today}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
    return date === next ? 'Tomorrow' : new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  };

  // ── The dial: drag it, or play the day ──
  const dial = $('dial');
  const range = $('dialRange');
  const play = $('dialPlay');
  range.max = String(HOURS - 1);
  range.step = '0.25';
  function dialText(x) {
    const conditions = preview()?.conditions;
    if (!conditions || !x) return 'Now';
    return `${dayName(conditions.time)} ${conditions.time.slice(11, 16)}, ${temp(conditions.temperature_2m)}, ${describeCode(conditions.weather_code, conditions.is_day).text.toLowerCase()}`;
  }
  function setDial(x) {
    range.value = String(x);
    dial.style.setProperty('--at', `${(x / (HOURS - 1)) * 100}%`);
    const text = dialText(x);
    range.setAttribute('aria-valuetext', text);
    $('dialNow').textContent = text;
  }
  function stop() {
    if (!playing) return;
    cancelAnimationFrame(playing);
    playing = 0;
    play.setAttribute('aria-pressed', 'false');
    play.querySelector('span').textContent = 'Play the day';
  }
  function start() {
    let from = Number(range.value);
    if (from >= HOURS - 1) from = 0;
    const until = Math.min(HOURS - 1, from + 24);
    let began = 0;
    let shown = -1;
    play.setAttribute('aria-pressed', 'true');
    play.querySelector('span').textContent = 'Pause';
    const frame = (t) => {
      began ||= t;
      const x = Math.min(until, from + ((t - began) / 1000) * (24 / PLAY_SECONDS));
      // Ten minutes of the day at a time (an hour with reduced motion): finer steps would look the same.
      const step = reduce ? 1 : 1 / 6;
      const now = Math.floor(x / step) * step;
      if (now !== shown) { shown = now; showMoment(first + now, true); }
      if (x >= until) { stop(); return; }
      playing = requestAnimationFrame(frame);
    };
    playing = requestAnimationFrame(frame);
  }
  play.addEventListener('click', () => (playing ? stop() : start()));
  range.addEventListener('input', () => {
    stop();
    const x = Number(range.value);
    if (x === 0) backToNow(); else showMoment(first + x, true);
  });

  // ── The chart ──
  const box = $('chart');
  const readout = $('chartReadout');
  function drawChart() {
    if (!hours.length || !box.clientWidth) return;
    const span = hours.slice(0, HOURS);
    const f = state.unit === 'f';
    const convert = measure === 'temperature' ? (v) => (f ? (v * 9) / 5 + 32 : v) : measure === 'wind' ? (v) => (f ? v * 0.621371 : v) : (v) => v;
    const print = measure === 'temperature' ? (v) => `${Math.round(v)}°` : measure === 'rain' ? (v) => `${v}%` : (v) => String(Math.round(v));
    const out = chartSvg(span, measure, box.clientWidth, box.clientWidth < 560 ? 210 : 250, { convert, print });
    geometry = out?.geometry ?? null;
    box.innerHTML = out?.svg ?? '<p class="desc">No figures for this from the weather service.</p>';
    if (!reduce) box.classList.add('draw');
    const m = MEASURES[measure];
    $('chartKey').innerHTML = m.second ? `<span class="k main">${esc(m.label)}</span><span class="k second">${esc(m.secondLabel)}</span>` : '';
    markChart();
  }
  function describeHour(h) {
    const parts = [`${dayName(h.time)} ${h.time.slice(11, 16)}`, describeCode(h.code, h.isDay).text];
    if (measure === 'temperature') parts.push(`${temp(h.temperature)}, feels like ${temp(h.feels)}`);
    if (measure === 'rain') parts.push(h.rainChance == null ? 'no figure' : `${h.rainChance}% chance${h.precipitation >= 0.05 ? `, ${Math.round(h.precipitation * 10) / 10} mm` : ''}`);
    if (measure === 'wind') parts.push(`${wind(h.wind)}, gusts to ${wind(h.gusts)}`);
    if (measure === 'air') parts.push(h.aqi == null ? 'no figure' : `US AQI ${Math.round(h.aqi)}`);
    return parts.join(' · ');
  }
  function markChart() {
    const cursor = box.querySelector('.cursor');
    const p = preview();
    const i = p ? Math.round(p.x - first) : 0;
    const h = hours[i];
    if (!h) return;
    readout.textContent = describeHour(h);
    if (!cursor || !geometry) return;
    const v = geometry.main[i];
    cursor.toggleAttribute('hidden', v == null);
    if (v == null) return;
    cursor.querySelector('line').setAttribute('x1', geometry.x(i));
    cursor.querySelector('line').setAttribute('x2', geometry.x(i));
    cursor.querySelector('circle').setAttribute('cx', geometry.x(i));
    cursor.querySelector('circle').setAttribute('cy', geometry.y(v));
  }
  const pick = (e, chosen) => {
    if (!geometry) return;
    stop();
    const i = hourAt(geometry, e.clientX - box.getBoundingClientRect().left, Math.min(HOURS, hours.length));
    if (i === 0) backToNow(); else showMoment(first + i, chosen);
  };
  let held = false;
  box.addEventListener('pointerdown', (e) => { held = true; pick(e, true); });
  box.addEventListener('pointermove', (e) => { if (held || (e.pointerType === 'mouse' && !preview()?.chosen)) pick(e, held); });
  addEventListener('pointerup', () => { held = false; });
  addEventListener('pointercancel', () => { held = false; });
  box.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && preview() && !preview().chosen) backToNow(); });
  let width = 0;
  new ResizeObserver(() => { if (box.clientWidth !== width) { width = box.clientWidth; box.classList.remove('draw'); drawChart(); } }).observe(box);

  /** Radio buttons that look like one control: arrow keys move, as a keyboard user expects. */
  function choices(host, items, current, onPick) {
    host.innerHTML = items.map(([key, label]) => `<button type="button" role="radio" data-key="${esc(key)}" aria-checked="${key === current}" tabindex="${key === current ? 0 : -1}">${esc(label)}</button>`).join('');
    const set = (key, focus) => {
      for (const b of host.children) {
        const on = b.dataset.key === key;
        b.setAttribute('aria-checked', String(on));
        b.tabIndex = on ? 0 : -1;
        if (on && focus) b.focus();
      }
      onPick(key);
    };
    host.onclick = (e) => { const b = e.target.closest('button'); if (b) set(b.dataset.key); };
    host.onkeydown = (e) => {
      const move = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!move) return;
      e.preventDefault();
      const i = items.findIndex(([key]) => host.querySelector('[aria-checked="true"]')?.dataset.key === key);
      set(items[(i + move + items.length) % items.length][0], true);
    };
  }
  choices($('measures'), Object.entries(MEASURES).map(([k, m]) => [k, m.label]), measure, (key) => { measure = key; drawChart(); });

  // ── When to go out ──
  choices($('activities'), Object.entries(ACTIVITIES).map(([k, a]) => [k, a.name]), activity, (key) => {
    activity = key;
    save('weather:activity', key);
    drawPlan();
  });
  function drawPlan() {
    if (!hours.length) return;
    const windows = bestWindows(hours, activity);
    const a = ACTIVITIES[activity];
    const [top] = windows;
    const obstacle = mainObstacle(hours, activity);
    $('planAnswer').textContent = top
      ? `${dayName(top.start)}, ${top.start.slice(11, 16)} to ${top.end.slice(11, 16)}`
      : 'Not in the next three days';
    $('planWhy').textContent = top
      ? `The best time to ${a.verb}. ${describeWindow(top, activity, degrees)}`
      : `No stretch of ${a.hours === 1 ? 'an hour' : `${a.hours} hours`} looks good enough to ${a.verb}${obstacle ? `: ${obstacle} gets in the way` : ''}.`;
    $('planMore').innerHTML = windows.map((w, i) => `<li><button type="button" data-at="${esc(w.start)}"><b>${esc(w.verdict)}</b><span>${esc(dayName(w.start))} ${esc(w.start.slice(11, 16))} to ${esc(w.end.slice(11, 16))}</span><small>${esc(describeWindow(w, activity, degrees))}</small></button></li>`).join('');

    // Three days, an hour to a cell: the brighter the better for this activity.
    const inWindow = new Set(windows.flatMap((w) => w.hours.map((h) => h.time)));
    const days = [...new Set(hours.map((h) => h.time.slice(0, 10)))].slice(0, 4);
    $('planGrid').innerHTML = days.map((date) => {
      const row = Array.from({ length: 24 }, (_, hour) => {
        const h = hours.find((x) => x.time === `${date}T${String(hour).padStart(2, '0')}:00`);
        if (!h) return '<i class="gone"></i>';
        const { score, losses } = scoreHour(h, activity);
        const why = losses[0] ? `, ${losses[0].why}` : '';
        return `<i data-at="${esc(h.time)}" class="${inWindow.has(h.time) ? 'best' : ''}" style="--s:${(score / 100).toFixed(2)}" title="${esc(`${h.time.slice(11, 16)}: ${verdict(score)}${why}`)}"></i>`;
      }).join('');
      return `<span>${new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })}</span><div>${row}</div>`;
    }).join('');
  }
  const jump = (e) => {
    const time = e.target.closest('[data-at]')?.dataset.at;
    const i = hours.findIndex((h) => h.time === time);
    if (i < 0) return;
    stop();
    if (i === 0) backToNow(); else showMoment(first + i, true);
  };
  $('planGrid').addEventListener('click', jump);
  $('planMore').addEventListener('click', jump);

  // ── Is this normal? Asked for once the section is near, and kept for the day ──
  let asked = '';
  let usual = null;
  async function askUsual() {
    const { data, place } = state;
    if (!data || !place) return;
    const today = data.current.time.slice(0, 10);
    const key = `${place.latitude.toFixed(1)},${place.longitude.toFixed(1)},${today}`;
    if (asked === key) return;
    asked = key;
    usual = null;
    $('usualCard').hidden = true;
    let years = keptYears(load(USUAL), key);
    if (!years) {
      const queries = usualQueries(place.latitude, place.longitude, today);
      years = await Promise.all(queries.map(({ year, url }) => getJson(url).then((body) => readYear(year, body), () => null)));
      if (asked !== key) return; // the page has moved on to another place
      if (years.filter(Boolean).length >= 5) save(USUAL, keepYears(load(USUAL), key, years));
      else asked = ''; // the archive did not answer: try again when the page is next drawn
    }
    usual = years;
    drawUsual();
  }
  function drawUsual() {
    const high = state.data?.daily?.temperature_2m_max?.[0];
    const c = usual && compareWithUsual(high, usual);
    $('usualCard').hidden = !c;
    if (!c) return;
    const f = state.unit === 'f';
    const gap = (v) => `${Math.round(f ? v * 1.8 : v)}°`;
    $('usualTitle').textContent = c.level === 'usual' ? 'A normal day for the time of year' : `${c.level === 'far' ? 'Much ' : ''}${c.difference > 0 ? 'warmer' : 'colder'} than usual`.replace(/^./, (l) => l.toUpperCase());
    $('usualText').textContent = `Today's high of ${temp(high)} ${usualText(c, { gap, temp: degrees })} ${rankText(c)}`;
    const values = [...c.years.map((y) => y.high), high, c.usual];
    const low = Math.min(...values) - 1;
    const top = Math.max(...values) + 1;
    const x = (v) => (((v - low) / (top - low)) * 100).toFixed(2);
    // Years whose highs nearly match step up a row, so no dot hides another.
    const rows = [];
    const dots = [...c.years].sort((a, b) => a.high - b.high).map((y) => {
      let row = 0;
      while (rows[row] != null && Number(x(y.high)) - rows[row] < 7.5) row++;
      rows[row] = Number(x(y.high));
      return `<span class="y" style="left:${x(y.high)}%;--row:${row}" title="${y.year}: ${esc(temp(y.high))}"><i></i>${String(y.year).slice(2).padStart(3, '’')}</span>`;
    }).join('');
    $('usualPlot').style.setProperty('--rows', String(rows.length));
    $('usualPlot').innerHTML = `${dots}<span class="mean" style="left:${x(c.usual)}%"><b>Average ${esc(degrees(c.usual))}</b></span><span class="today" style="left:${x(high)}%"><b>Today ${esc(degrees(high))}</b></span>`;
    $('usualPlot').setAttribute('aria-label', `Highs on this date: ${c.years.map((y) => `${y.year} ${temp(y.high)}`).join(', ')}. Today ${temp(high)}.`);
  }
  const near = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) askUsual(); }, { rootMargin: '600px 0px' });
  near.observe($('dailyCard'));

  // ── Places: the ones saved here, and a few skies from round the world ──
  try { saved = (JSON.parse(load(SAVED) || '[]') || []).map(validPlace).filter(Boolean).slice(0, 8); } catch { saved = []; }
  const star = $('star');
  star.addEventListener('click', () => {
    const { place } = state;
    if (!place) return;
    const had = saved.some((p) => same(p, place));
    saved = had ? saved.filter((p) => !same(p, place)) : [{ ...place, accuracy: undefined, detail: undefined }, ...saved].slice(0, 8);
    save(SAVED, JSON.stringify(saved));
    drawStar();
    askSkies();
  });
  function drawStar() {
    const on = saved.some((p) => same(p, state.place));
    star.setAttribute('aria-pressed', String(on));
    star.title = star.ariaLabel = on ? 'Remove from saved places' : 'Save this place';
  }
  let skies = [];
  async function askSkies() {
    const places = [...saved, ...WORLD.filter((w) => !saved.some((s) => same(s, w)))].slice(0, Math.max(6, saved.length));
    try {
      const { body } = await getJsonSaved(skiesQuery(places));
      skies = skiesFromResponse(places, body);
      drawSkies();
    } catch { /* the section stays hidden: an extra, not the forecast */ }
  }
  const moodOf = (s) => {
    const { icon } = describeCode(s.code, 1);
    if (s.code >= 95) return 'storm';
    if (icon === '❄️' || icon === '🌨️' || s.code === 45 || s.code === 48) return s.isDay ? 'snow' : 'night';
    if (s.code >= 51) return 'rain';
    if (s.isDay === 0) return 'night';
    return s.code === 3 || s.clouds > 70 ? 'cloudy' : 'clear';
  };
  function drawSkies() {
    $('skiesCard').hidden = !skies.length;
    const clock = (s) => new Date(Date.now() + s.offset * 1000).toISOString().slice(11, 16);
    $('skies').innerHTML = skies.map((s, i) => `<li><button type="button" class="skycard" data-i="${i}" data-mood="${moodOf(s)}">
      <span class="where"><b>${esc(s.place.name)}</b><small>${esc(countryName(s.place.country_code))}</small></span>
      ${draw(describeCode(s.code, s.isDay).icon)}
      <span class="deg">${esc(degrees(s.temperature))}</span>
      <span class="how">${esc(describeCode(s.code, s.isDay).text)}<small>${clock(s)} there</small></span></button></li>`).join('');
    // The first three that are not the place on screen, under the search box.
    const others = skies.filter((s) => !same(s.place, state.place)).slice(0, 3);
    $('tryRow').hidden = !others.length;
    $('tryRow').innerHTML = others.map((s) => `<button type="button" data-i="${skies.indexOf(s)}">${draw(describeCode(s.code, s.isDay).icon)}${esc(s.place.name)} ${esc(degrees(s.temperature))}</button>`).join('');
  }
  const openSky = (e) => {
    const s = skies[e.target.closest('[data-i]')?.dataset.i];
    if (!s) return;
    stop();
    scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
    go(s.place);
  };
  $('skies').addEventListener('click', openSky);
  $('tryRow').addEventListener('click', openSky);
  askSkies();

  return {
    /** Draws everything again for the forecast in `state`. */
    render() {
      const { data, air, airHourly } = state;
      hours = hoursAhead(data.hourly, data.current.time, airHourly);
      first = Math.max(0, data.hourly.time.indexOf(at(0)));
      $('nowBrief').textContent = dayBrief(data.hourly, hours, data.current.time, degrees);
      $('measures').querySelector('[data-key="air"]').hidden = !hours.some((h) => Number.isFinite(h.aqi)) || !air;
      for (const id of ['planCard', 'dial']) $(id).hidden = !hours.length;
      drawChart();
      drawPlan();
      drawStar();
      drawUsual();
      if (skies.length) drawSkies();
      const r = $('dailyCard').getBoundingClientRect();
      if (r.top < innerHeight + 600) askUsual();
      this.mark();
    },
    /** The hour shown in the sky changed: the dial, the chart and the grid follow it. */
    mark() {
      const p = preview();
      if (!p) stop();
      setDial(p ? Math.max(0, Math.min(HOURS - 1, p.x - first)) : 0);
      markChart();
      for (const el of $('planGrid').querySelectorAll('.on')) el.classList.remove('on');
      if (p) $('planGrid').querySelector(`[data-at="${CSS.escape(p.at)}"]`)?.classList.add('on');
      // While another hour is chosen, the opening view is that hour's: its temperature over its sky.
      const c = p?.chosen ? p.conditions : state.data.current;
      $('nowTemp').textContent = temp(c.temperature_2m);
      $('nowSummary').textContent = p?.chosen
        ? `${dayName(c.time)} ${c.time.slice(11, 16)}: ${describeCode(c.weather_code, c.is_day).text.toLowerCase()}.`
        : summarise(state.data.current, state.unit);
    },
    stop,
    get playing() { return playing !== 0; },
  };
}

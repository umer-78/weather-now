// The next 48 hours as one picture: a smooth line or bars for the measure chosen, night
// shaded behind it, and a cursor that follows the pointer (and the hour shown in the sky).
// The geometry is pure and tested; only drawChart touches a page.

export const MEASURES = {
  temperature: { label: 'Temperature', key: 'temperature', kind: 'line', second: 'feels', secondLabel: 'Feels like' },
  rain: { label: 'Rain', key: 'rainChance', kind: 'bars', floor: 0, ceiling: 100, unit: '%' },
  wind: { label: 'Wind', key: 'wind', kind: 'line', floor: 0, second: 'gusts', secondLabel: 'Gusts' },
  air: { label: 'Air quality', key: 'aqi', kind: 'line', floor: 0 },
};

/** Round numbers that cover a range, about `count` of them. */
export function niceTicks(low, high, count = 4) {
  if (!(high > low)) { high = low + 1; }
  const raw = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? raw;
  const from = Math.floor(low / step) * step;
  const out = [];
  for (let v = from; v < high + step * 0.999; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

/** A curve through the points that never overshoots them (monotone cubic), as an SVG path. */
export function smoothPath(points) {
  const n = points.length;
  if (!n) return '';
  const f = (v) => Math.round(v * 10) / 10;
  if (n < 3) return points.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join('');
  const slope = [];
  for (let i = 0; i < n - 1; i++) slope.push((points[i + 1][1] - points[i][1]) / ((points[i + 1][0] - points[i][0]) || 1));
  const m = [slope[0]];
  for (let i = 1; i < n - 1; i++) m.push(slope[i - 1] * slope[i] <= 0 ? 0 : (2 * slope[i - 1] * slope[i]) / (slope[i - 1] + slope[i]));
  m.push(slope[n - 2]);
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const h = (x1 - x0) / 3;
    d += `C${f(x0 + h)} ${f(y0 + m[i] * h)} ${f(x1 - h)} ${f(y1 - m[i + 1] * h)} ${f(x1)} ${f(y1)}`;
  }
  return d;
}

/** Runs of night in the hours, as [from, to) indexes. */
export function nights(hours) {
  const out = [];
  let from = -1;
  hours.forEach((h, i) => {
    if (h.isDay === 0 && from < 0) from = i;
    if (h.isDay !== 0 && from >= 0) { out.push([from, i]); from = -1; }
  });
  if (from >= 0) out.push([from, hours.length]);
  return out;
}

/** Everything a drawing needs, in pixels: the scale, the points, the ticks. `convert` puts a value in the unit shown. */
export function chartGeometry(hours, measure, width, height, convert = (v) => v) {
  const m = MEASURES[measure];
  const pad = { top: 26, right: 12, bottom: 26, left: 40 };
  const value = (h, key) => (Number.isFinite(h[key]) ? convert(h[key]) : null);
  const main = hours.map((h) => value(h, m.key));
  const second = m.second ? hours.map((h) => value(h, m.second)) : [];
  const all = [...main, ...second].filter((v) => v != null);
  if (!all.length) return null;
  let low = m.floor ?? Math.min(...all);
  let high = m.ceiling ?? Math.max(...all);
  const ticks = m.ceiling ? [0, 25, 50, 75, 100] : niceTicks(low, high);
  low = Math.min(low, ticks[0]);
  high = Math.max(high, ticks.at(-1));
  const step = (width - pad.left - pad.right) / hours.length;
  const x = (i) => pad.left + step * (i + 0.5);
  const y = (v) => pad.top + (1 - (v - low) / (high - low || 1)) * (height - pad.top - pad.bottom);
  const line = (values) => values.map((v, i) => (v == null ? null : [x(i), y(v)])).filter(Boolean);
  return { pad, step, x, y, ticks, main, second, points: line(main), secondPoints: line(second), base: height - pad.bottom, low, high };
}

/** The index of the hour under a pointer. */
export const hourAt = (g, px, count) => Math.max(0, Math.min(count - 1, Math.floor((px - g.pad.left) / g.step)));

const weekday = (time) => new Date(`${time.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });

/** The chart as SVG markup. */
export function chartSvg(hours, measure, width, height, { convert, print = (v) => String(Math.round(v)) } = {}) {
  const m = MEASURES[measure];
  const g = chartGeometry(hours, measure, width, height, convert);
  if (!g) return null;
  const f = (v) => Math.round(v * 10) / 10;
  const inner = width - g.pad.right;
  const parts = [];
  for (const [a, b] of nights(hours)) parts.push(`<rect class="night" x="${f(g.pad.left + a * g.step)}" y="${g.pad.top - 12}" width="${f((b - a) * g.step)}" height="${f(g.base - g.pad.top + 12)}"/>`);
  for (const t of g.ticks) parts.push(`<line class="grid" x1="${g.pad.left}" x2="${inner}" y1="${f(g.y(t))}" y2="${f(g.y(t))}"/><text class="tick" x="${g.pad.left - 8}" y="${f(g.y(t) + 4)}" text-anchor="end">${print(t)}</text>`);
  // Every six hours on a wide chart, every twelve on a phone; a new day is named.
  const every = g.step * 6 < 44 ? 12 : 6;
  hours.forEach((h, i) => {
    const hour = Number(h.time.slice(11, 13));
    if (hour % every || g.x(i) > inner - 14) return;
    parts.push(`<text class="tick${hour === 0 ? ' day' : ''}" x="${f(g.x(i))}" y="${height - 6}" text-anchor="middle">${hour === 0 ? weekday(h.time) : h.time.slice(11, 16)}</text>`);
    if (hour === 0) parts.push(`<line class="midnight" x1="${f(g.pad.left + i * g.step)}" x2="${f(g.pad.left + i * g.step)}" y1="${g.pad.top - 12}" y2="${g.base}"/>`);
  });
  if (m.kind === 'bars') {
    const w = Math.max(2, g.step - 2);
    g.main.forEach((v, i) => {
      if (!v) return;
      const top = g.y(v);
      const r = Math.min(4, w / 2, g.base - top);
      const x0 = g.x(i) - w / 2;
      parts.push(`<path class="bar-rain" d="M${f(x0)} ${g.base}V${f(top + r)}q0 ${-f(r)} ${f(r)} ${-f(r)}h${f(w - 2 * r)}q${f(r)} 0 ${f(r)} ${f(r)}V${g.base}z"/>`);
    });
    parts.push(`<line class="axis" x1="${g.pad.left}" x2="${inner}" y1="${g.base}" y2="${g.base}"/>`);
  } else {
    const path = smoothPath(g.points);
    parts.push(`<path class="area" d="${path}L${f(g.points.at(-1)[0])} ${g.base}L${f(g.points[0][0])} ${g.base}Z"/>`);
    if (g.secondPoints.length) parts.push(`<path class="second" d="${smoothPath(g.secondPoints)}"/>`);
    parts.push(`<path class="line" d="${path}" pathLength="1"/>`);
    // Only the peak and the dip carry a number.
    const known = g.main.map((v, i) => [v, i]).filter(([v]) => v != null);
    const top = known.reduce((a, b) => (b[0] > a[0] ? b : a));
    const bottom = known.reduce((a, b) => (b[0] < a[0] ? b : a));
    const mark = ([v, i], up) => `<circle class="dot" cx="${f(g.x(i))}" cy="${f(g.y(v))}" r="4"/><text class="value" x="${f(Math.min(inner - 12, Math.max(g.pad.left + 12, g.x(i))))}" y="${f(g.y(v) + (up ? -11 : 20))}" text-anchor="middle">${print(v)}</text>`;
    parts.push(mark(top, true));
    if (bottom[1] !== top[1] && !m.floor && m.floor !== 0) parts.push(mark(bottom, false));
  }
  parts.push(`<g class="cursor" hidden><line y1="${g.pad.top - 12}" y2="${g.base}"/><circle r="5"/></g>`);
  return { svg: `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true">${parts.join('')}</svg>`, geometry: g };
}

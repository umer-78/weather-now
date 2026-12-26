// "When should I go out?": scores every hour ahead for an activity, finds the best
// stretches and says why in plain words. No DOM and no fetch, so every rule is tested.
//
// An hour starts at 100 and loses points for whatever spoils that activity: wet, wind,
// heat, cold, dirty air, strong sun, the wrong light. The largest losses become the reason.

const num = (v) => (Number.isFinite(v) ? v : null);

/** What each activity cares about. Temperatures are "feels like", in °C; wind in km/h. */
export const ACTIVITIES = {
  walk: { name: 'Walk', verb: 'go for a walk', hours: 1, comfy: [8, 27], perDegree: 4, wind: 30, rain: 1, light: 'any', night: 18, air: 1, uv: 7 },
  run: { name: 'Run', verb: 'run', hours: 1, comfy: [3, 20], perDegree: 4.5, wind: 28, rain: 0.8, light: 'any', night: 14, air: 1.6, uv: 6 },
  cycle: { name: 'Cycle', verb: 'cycle', hours: 2, comfy: [8, 26], perDegree: 4, wind: 20, rain: 1.2, light: 'day', air: 1.4, uv: 7 },
  picnic: { name: 'Picnic', verb: 'eat outside', hours: 2, comfy: [17, 29], perDegree: 6, wind: 18, rain: 1.4, light: 'day', air: 1, uv: 7 },
  laundry: { name: 'Laundry', verb: 'dry clothes outside', hours: 4, comfy: [12, 60], perDegree: 3, wind: 45, rain: 1.6, light: 'day', humid: 1, air: 0, uv: 99 },
  stars: { name: 'Stargazing', verb: 'watch the stars', hours: 2, comfy: [2, 32], perDegree: 2, wind: 35, rain: 1.2, light: 'dark', cloud: 1, air: 0, uv: 99 },
};

/** One hour's score from 0 to 100 for an activity, with what it lost points for. */
export function scoreHour(hour, activity) {
  const a = typeof activity === 'string' ? ACTIVITIES[activity] : activity;
  if (!a || !hour) return { score: 0, losses: [] };
  const losses = [];
  const lose = (points, why) => { if (points >= 1) losses.push({ points: Math.round(points), why }); };

  const dark = hour.isDay === 0;
  if (a.light === 'day' && dark) lose(100, 'dark');
  if (a.light === 'dark' && !dark) lose(100, 'daylight');
  if (a.light === 'any' && dark) lose(a.night, 'dark');

  // Rain: the chance counts even when the amount is small, and the amount on top of it.
  const chance = num(hour.rainChance) ?? 0;
  const mm = num(hour.precipitation) ?? 0;
  lose(Math.min(95, Math.max(0, chance - 15) * 0.8 * a.rain + Math.min(40, mm * 30) * a.rain), 'rain');

  const feels = num(hour.feels) ?? num(hour.temperature);
  if (feels != null) {
    const [low, high] = a.comfy;
    if (feels < low) lose(Math.min(80, (low - feels) * a.perDegree), 'cold');
    if (feels > high) lose(Math.min(85, (feels - high) * a.perDegree * 1.3), 'heat');
  }
  const wind = Math.max(num(hour.wind) ?? 0, (num(hour.gusts) ?? 0) * 0.65);
  if (wind > a.wind) lose(Math.min(70, (wind - a.wind) * 2.2), 'wind');
  if (a.cloud) lose(Math.max(0, (num(hour.cloud) ?? 0) - 15) * a.cloud, 'cloud');
  if (a.humid) lose(Math.max(0, (num(hour.humidity) ?? 0) - 65) * 1.6 * a.humid, 'damp air');
  const aqi = num(hour.aqi);
  if (a.air && aqi > 100) lose(Math.min(70, (aqi - 100) * 0.35 * a.air + 8 * a.air), 'poor air');
  const uv = num(hour.uv);
  if (uv > a.uv) lose((uv - a.uv) * 7, 'strong sun');

  losses.sort((x, y) => y.points - x.points);
  return { score: Math.max(0, 100 - losses.reduce((sum, l) => sum + l.points, 0)), losses };
}

export const VERDICTS = [[80, 'Great'], [62, 'Good'], [45, 'Fair'], [0, 'Poor']];
export const verdict = (score) => VERDICTS.find(([from]) => score >= from)[1];

/** The hours from `now` on, with everything the scoring needs, the air quality joined in by time. */
export function hoursAhead(hourly, now, air, count = 72) {
  const start = hourly?.time?.findIndex((t) => t.slice(0, 13) >= String(now).slice(0, 13)) ?? -1;
  if (start === -1) return [];
  const aqi = new Map((air?.time ?? []).map((t, i) => [t, air.us_aqi?.[i]]));
  const at = (key, i) => hourly[key]?.[i] ?? null;
  return hourly.time.slice(start, start + count).map((time, k) => {
    const i = start + k;
    return {
      time, temperature: at('temperature_2m', i), feels: at('apparent_temperature', i) ?? at('temperature_2m', i),
      code: at('weather_code', i), isDay: at('is_day', i), rainChance: at('precipitation_probability', i), precipitation: at('precipitation', i),
      wind: at('wind_speed_10m', i), gusts: at('wind_gusts_10m', i), cloud: at('cloud_cover', i), humidity: at('relative_humidity_2m', i),
      uv: at('uv_index', i), aqi: aqi.get(time) ?? null,
    };
  });
}

/**
 * The best stretches for an activity, best first and never overlapping. A stretch is as long
 * as the activity needs, then grows while the hours beside it are about as good.
 */
export function bestWindows(hours, key, { count = 3, floor = 45, longest = 6 } = {}) {
  const a = ACTIVITIES[key];
  if (!a || !hours?.length) return [];
  const scored = hours.map((h) => scoreHour(h, a));
  const taken = new Array(hours.length).fill(false);
  const out = [];
  while (out.length < count) {
    let best = null;
    for (let i = 0; i + a.hours <= hours.length; i++) {
      if (taken.slice(i, i + a.hours).some(Boolean)) continue;
      const slice = scored.slice(i, i + a.hours).map((s) => s.score);
      // A stretch is only as good as its worst hour allows; earlier wins a tie.
      const value = Math.min(...slice) * 0.6 + (slice.reduce((x, y) => x + y, 0) / slice.length) * 0.4;
      if (!best || value > best.value + 0.5) best = { from: i, to: i + a.hours, value };
    }
    if (!best || best.value < floor) break;
    const near = (i) => i >= 0 && i < hours.length && !taken[i] && scored[i].score >= best.value - 6;
    while (best.to - best.from < longest && near(best.to)) best.to++;
    while (best.to - best.from < longest && near(best.from - 1)) best.from--;
    // The hours touching a chosen stretch are not offered again as a separate one.
    for (let i = Math.max(0, best.from - 1); i < Math.min(hours.length, best.to + 1); i++) taken[i] = true;
    const inside = hours.slice(best.from, best.to);
    const score = Math.round(scored.slice(best.from, best.to).reduce((s, h) => s + h.score, 0) / inside.length);
    out.push({ start: inside[0].time, end: endOf(inside.at(-1).time), hours: inside, score, verdict: verdict(score) });
  }
  return out;
}

/** The end of an hour that starts at a local time: 2026-12-25T23:00 ends at 2026-12-26T00:00. */
export function endOf(time) {
  const t = Date.parse(`${time.slice(0, 13)}:00:00Z`);
  return Number.isFinite(t) ? new Date(t + 3600000).toISOString().slice(0, 16) : time;
}

const range = (values) => {
  const v = values.filter((x) => Number.isFinite(x));
  return v.length ? [Math.min(...v), Math.max(...v)] : null;
};

/** Why a stretch is a good one: what the weather does in it, in a line. `temp` prints a temperature. */
export function describeWindow(win, key, temp = (c) => `${Math.round(c)}°`) {
  const parts = [];
  const feels = range(win.hours.map((h) => h.feels));
  if (feels) {
    const [low, high] = feels.map(Math.round);
    parts.push(low === high ? `feels like ${temp(low)}` : `feels like ${temp(low)} to ${temp(high)}`);
  }
  const chance = range(win.hours.map((h) => h.rainChance))?.[1];
  if (chance != null) parts.push(chance < 15 ? 'dry' : `${chance}% chance of rain at most`);
  if (key === 'stars') {
    const cloud = range(win.hours.map((h) => h.cloud))?.[1];
    if (cloud != null) parts.push(cloud < 20 ? 'clear sky' : `up to ${Math.round(cloud)}% cloud`);
  } else {
    const wind = range(win.hours.map((h) => h.wind))?.[1];
    if (wind != null) parts.push(wind < 12 ? 'little wind' : wind < 28 ? 'a breeze' : 'windy');
  }
  const aqi = range(win.hours.map((h) => h.aqi))?.[1];
  if (ACTIVITIES[key]?.air && aqi > 100) parts.push(`air quality index ${Math.round(aqi)}`);
  const text = parts.join(', ');
  return text ? `${text[0].toUpperCase()}${text.slice(1)}.` : '';
}

/** What spoils an activity most over the hours ahead, for when there is no good stretch. */
export function mainObstacle(hours, key) {
  const totals = new Map();
  for (const h of hours) {
    for (const l of scoreHour(h, key).losses) {
      if (l.why === 'dark' || l.why === 'daylight') continue; // the clock, not the weather
      totals.set(l.why, (totals.get(l.why) ?? 0) + l.points);
    }
  }
  return [...totals].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

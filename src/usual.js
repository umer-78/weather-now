// "Is this normal?": today's high beside the same week of the last ten years, from
// Open-Meteo's archive of past weather (ERA5 reanalysis). Pure rules, tested.

export const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

/** One small request a year: the seven days around this date. `today` is the place's own date. */
export function usualQueries(latitude, longitude, today, years = 10) {
  const [y, m, d] = String(today).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return [];
  return Array.from({ length: years }, (_, i) => {
    const year = y - 1 - i;
    const middle = Date.UTC(year, m - 1, m === 2 && d === 29 ? 28 : d); // 29 February only comes round every four years
    return {
      year,
      url: `${ARCHIVE_URL}?${new URLSearchParams({
        latitude: Number(latitude).toFixed(2), longitude: Number(longitude).toFixed(2),
        start_date: iso(middle - 3 * DAY), end_date: iso(middle + 3 * DAY),
        daily: 'temperature_2m_max,temperature_2m_min', timezone: 'auto',
      })}`,
    };
  });
}

const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;

/** One year's answer: the high on the day itself, and the mean high of its week. */
export function readYear(year, body) {
  const highs = body?.daily?.temperature_2m_max;
  if (!Array.isArray(highs)) return null;
  const good = highs.filter((v) => Number.isFinite(v));
  const middle = highs[Math.floor(highs.length / 2)];
  if (good.length < 4 || !Number.isFinite(middle)) return null;
  return { year, high: middle, week: mean(good) };
}

/** Today's high against those years; null with fewer than five of them, too few to call usual. */
export function compareWithUsual(high, years) {
  const known = (years ?? []).filter(Boolean).sort((a, b) => a.year - b.year);
  if (!Number.isFinite(high) || known.length < 5) return null;
  const usual = mean(known.map((y) => y.week));
  const difference = high - usual;
  const warmerThan = known.filter((y) => high > y.high).length;
  const warmest = known.reduce((a, b) => (b.high > a.high ? b : a));
  const coldest = known.reduce((a, b) => (b.high < a.high ? b : a));
  const size = Math.abs(difference);
  const level = size < 1.5 ? 'usual' : size < 7 ? 'different' : 'far';
  return { usual, difference, warmerThan, of: known.length, warmest, coldest, level, years: known };
}

/** The comparison, to follow "Today's high of 22°C". `gap` prints a difference in degrees, `temp` a temperature. */
export function usualText(c, { gap = (v) => `${Math.round(v)}°`, temp = (v) => `${Math.round(v)}°` } = {}) {
  if (!c) return '';
  const side = c.difference > 0 ? 'warmer' : 'colder';
  if (c.level === 'usual') return `is about what this week usually brings. The average high is ${temp(c.usual)}.`;
  const far = c.level === 'far' ? ', a long way from normal' : '';
  return `is ${gap(Math.abs(c.difference))} ${side} than this week usually is${far}. The average high is ${temp(c.usual)}.`;
}

/** How today ranks: "Warmer than 8 of the last 10 years on this date." */
export function rankText(c) {
  if (!c) return '';
  if (c.warmerThan === c.of) return `The warmest of the last ${c.of} years on this date.`;
  if (c.warmerThan === 0) return `The coldest of the last ${c.of} years on this date.`;
  return `Warmer than ${c.warmerThan} of the last ${c.of} years on this date.`;
}

/**
 * The past years never change, so a place's ten are asked for once a day. These two keep
 * the answers for the last few places in one saved string: { "31.5,74.3,2026-12-25": years }.
 */
export function keptYears(saved, key) {
  try {
    const years = JSON.parse(saved || '{}')?.[key];
    return Array.isArray(years) ? years : null;
  } catch { return null; }
}
export function keepYears(saved, key, years, places = 8) {
  let all = {};
  try { all = JSON.parse(saved || '{}') ?? {}; } catch { /* damaged: start again */ }
  const today = key.slice(-10);
  const others = Object.entries(all).filter(([k, v]) => k !== key && k.endsWith(today) && Array.isArray(v));
  return JSON.stringify(Object.fromEntries([...others.slice(1 - places), [key, years]]));
}

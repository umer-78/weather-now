// The day in two or three sentences, the way a friend would tell you: where the
// temperature is going, whether to take an umbrella, what to wear. Tested, no DOM.
import { rainOutlook } from './weather.js';

const hourOf = (time) => Number(time.slice(11, 13));

/** Part of the day an hour belongs to, in words that fit after "by" or "this". */
export function partOfDay(hour) {
  if (hour < 5) return 'night';
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  if (hour < 21) return 'evening';
  return 'night';
}

/** What to wear for the coldest and warmest it will feel while people are up and about. */
export function wear(low, high) {
  if (!Number.isFinite(low) || !Number.isFinite(high)) return '';
  if (high < 2) return 'Hat, gloves and your warmest coat.';
  if (high < 10) return 'A warm coat all day.';
  if (low < 10 && high >= 18) return 'Dress in layers: a coat early and late, less at midday.';
  if (low < 12) return 'Take a jacket.';
  if (high >= 35) return 'Light, loose clothes, water and shade.';
  if (high >= 27) return 'Light clothes.';
  if (low < 17) return 'A light layer is enough.';
  return 'No jacket needed.';
}

/**
 * `hours` from hoursAhead(). Tells the rest of the day, or tonight and tomorrow once the
 * evening is under way. `temp` prints a temperature in the unit in use.
 */
export function dayBrief(hourly, hours, now, temp = (c) => `${Math.round(c)}°`) {
  const next = (hours ?? []).slice(0, 18).filter((h) => Number.isFinite(h.temperature));
  if (next.length < 6) return '';
  const today = String(now).slice(0, 10);
  const peak = next.reduce((a, b) => (b.temperature > a.temperature ? b : a));
  const dip = next.reduce((a, b) => (b.temperature < a.temperature ? b : a));
  const first = next[0];
  const when = (h) => `${h.time.slice(0, 10) === today ? '' : 'tomorrow '}${h.time.slice(11, 16)}`;
  const out = [];

  if (peak.temperature - first.temperature >= 2 && peak !== first) out.push(`Warming to ${temp(peak.temperature)} by ${when(peak)}.`);
  else if (first.temperature - dip.temperature >= 2) out.push(`Cooling to ${temp(dip.temperature)} by ${when(dip)}.`);
  else out.push(`Steady near ${temp(first.temperature)} through the ${partOfDay(hourOf(next[Math.min(8, next.length - 1)].time))}.`);

  const wet = rainOutlook(hourly, now, 18);
  if (wet.next) out.push(wet.next.now ? `${wet.next.kind} now: take ${wet.next.kind === 'Snow' ? 'boots' : 'an umbrella'}.` : `${wet.next.kind} from ${wet.next.tomorrow ? 'tomorrow ' : ''}${wet.next.at}: take ${wet.next.kind === 'Snow' ? 'boots' : 'an umbrella'}.`);

  const gust = Math.max(...next.map((h) => h.gusts ?? 0));
  if (gust >= 60) out.push('Strong gusts: tie things down.');

  const awake = next.filter((h) => hourOf(h.time) >= 7 && hourOf(h.time) <= 22).map((h) => h.feels).filter(Number.isFinite);
  if (awake.length) out.push(wear(Math.min(...awake), Math.max(...awake)));
  return out.join(' ');
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVITIES, scoreHour, hoursAhead, bestWindows, describeWindow, mainObstacle, verdict, endOf } from '../src/plan.js';

const fine = { time: '2026-05-01T10:00', temperature: 18, feels: 18, isDay: 1, rainChance: 0, precipitation: 0, wind: 8, gusts: 14, cloud: 10, humidity: 50, uv: 3, aqi: 40 };
const day = (change = () => ({}), from = 0, count = 24) => Array.from({ length: count }, (_, k) => {
  const h = (from + k) % 24;
  const date = `2026-05-0${1 + Math.floor((from + k) / 24)}`;
  return { ...fine, time: `${date}T${String(h).padStart(2, '0')}:00`, isDay: h >= 6 && h < 19 ? 1 : 0, ...change(h, k) };
});

test('a fine hour scores full marks, and each thing that spoils it is named', () => {
  assert.equal(scoreHour(fine, 'walk').score, 100);
  for (const [change, why] of [[{ rainChance: 90 }, 'rain'], [{ feels: -5 }, 'cold'], [{ feels: 41 }, 'heat'], [{ wind: 60 }, 'wind'], [{ aqi: 210 }, 'poor air'], [{ uv: 11 }, 'strong sun']]) {
    const { score, losses } = scoreHour({ ...fine, ...change }, 'run');
    assert.ok(score < 80, `${why}: ${score}`);
    assert.equal(losses[0].why, why);
  }
});

test('light matters: no cycling in the dark, no stars by day', () => {
  assert.equal(scoreHour({ ...fine, isDay: 0 }, 'cycle').score, 0);
  assert.equal(scoreHour(fine, 'stars').score, 0);
  assert.ok(scoreHour({ ...fine, isDay: 0, cloud: 5 }, 'stars').score > 90);
  assert.ok(scoreHour({ ...fine, isDay: 0, cloud: 95 }, 'stars').score < 30, 'cloud hides the stars');
  assert.ok(scoreHour({ ...fine, isDay: 0 }, 'walk').score > 60, 'a walk after dark is allowed');
});

test('dirty air counts against a run more than a walk, and not at all for laundry', () => {
  const smog = { ...fine, aqi: 180, humidity: 40 };
  assert.ok(scoreHour(smog, 'run').score < scoreHour(smog, 'walk').score);
  assert.equal(scoreHour(smog, 'laundry').score, 100);
});

test('missing figures are not held against an hour', () => {
  const bare = { time: '2026-05-01T10:00', feels: 18, isDay: 1, rainChance: null, precipitation: null, wind: null, gusts: null, uv: null, aqi: null };
  assert.equal(scoreHour(bare, 'walk').score, 100);
  assert.deepEqual(scoreHour(null, 'walk'), { score: 0, losses: [] });
  assert.deepEqual(scoreHour(fine, 'nothing'), { score: 0, losses: [] });
});

test('the best stretch avoids the rain, and stretches never overlap', () => {
  const hours = day((h) => (h >= 9 && h <= 15 ? { rainChance: 95, precipitation: 2 } : {}));
  const windows = bestWindows(hours, 'cycle');
  assert.ok(windows.length >= 1);
  for (const w of windows) for (const h of w.hours) assert.ok(!(Number(h.time.slice(11, 13)) >= 9 && Number(h.time.slice(11, 13)) <= 15));
  const times = windows.flatMap((w) => w.hours.map((h) => h.time));
  assert.equal(new Set(times).size, times.length);
  assert.ok(windows[0].hours.length >= ACTIVITIES.cycle.hours);
});

test('no good stretch gives none, and says what is in the way', () => {
  const wet = day(() => ({ rainChance: 100, precipitation: 3 }));
  assert.deepEqual(bestWindows(wet, 'picnic'), []);
  assert.equal(mainObstacle(wet, 'picnic'), 'rain');
  assert.deepEqual(bestWindows([], 'walk'), []);
  assert.equal(mainObstacle(day((h) => ({ isDay: 0 })), 'cycle'), null, 'the dark is the clock, not the weather');
});

test('a stretch is described by what the weather does in it', () => {
  const [w] = bestWindows(day((h) => ({ feels: 12 + h / 2 })), 'walk');
  assert.match(describeWindow(w, 'walk'), /^Feels like \d+° to \d+°, dry, little wind\.$/);
  const [stars] = bestWindows(day(), 'stars');
  assert.match(describeWindow(stars, 'stars'), /clear sky/);
  assert.match(describeWindow({ hours: [{ ...fine, rainChance: 40, aqi: 155 }] }, 'run'), /40% chance of rain at most.*air quality index 155/);
});

test('hours ahead start now and carry the air quality of the same hour', () => {
  const hourly = { time: ['2026-05-01T09:00', '2026-05-01T10:00', '2026-05-01T11:00'], temperature_2m: [10, 11, 12], apparent_temperature: [9, null, 11], is_day: [1, 1, 1] };
  const hours = hoursAhead(hourly, '2026-05-01T10:15', { time: ['2026-05-01T11:00'], us_aqi: [88] });
  assert.deepEqual(hours.map((h) => h.time), ['2026-05-01T10:00', '2026-05-01T11:00']);
  assert.equal(hours[0].feels, 11, 'the air temperature when "feels like" is missing');
  assert.deepEqual(hours.map((h) => h.aqi), [null, 88]);
  assert.deepEqual(hoursAhead(null, '2026-05-01T10:15'), []);
});

test('verdicts and hour ends', () => {
  assert.deepEqual([95, 70, 50, 10].map(verdict), ['Great', 'Good', 'Fair', 'Poor']);
  assert.equal(endOf('2026-12-31T23:00'), '2027-01-01T00:00');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { niceTicks, smoothPath, nights, chartGeometry, hourAt, chartSvg } from '../src/chart.js';
import { dayBrief, wear, partOfDay } from '../src/brief.js';
import { conditionsAt } from '../src/mood.js';
import { skiesQuery, skiesFromResponse } from '../src/weather.js';

const hours = Array.from({ length: 48 }, (_, i) => ({
  time: new Date(Date.UTC(2026, 4, 1, 8) + i * 3600000).toISOString().slice(0, 16), temperature: 15 + 8 * Math.sin(i / 4), feels: 14 + 8 * Math.sin(i / 4),
  rainChance: i % 7 === 0 ? 60 : 0, wind: 10 + i / 4, gusts: 20 + i / 4, aqi: null, isDay: (i + 8) % 24 >= 6 && (i + 8) % 24 < 19 ? 1 : 0, code: 1,
}));

test('ticks are round and cover the range', () => {
  assert.deepEqual(niceTicks(3, 22), [0, 5, 10, 15, 20, 25]);
  assert.deepEqual(niceTicks(-8, -1), [-8, -6, -4, -2, 0]);
  assert.ok(niceTicks(5, 5).length >= 2, 'a flat day still has a scale');
});

test('the curve passes through its points and never overshoots a flat stretch', () => {
  const d = smoothPath([[0, 10], [10, 10], [20, 50], [30, 50]]);
  assert.match(d, /^M0 10C/);
  const ys = d.match(/-?[\d.]+/g).map(Number).filter((_, i) => i % 2);
  assert.ok(Math.min(...ys) >= 10 && Math.max(...ys) <= 50);
  assert.equal(smoothPath([]), '');
  assert.equal(smoothPath([[1, 2], [3, 4]]), 'M1 2L3 4');
});

test('nights are found, a night still running at the end included', () => {
  assert.deepEqual(nights([{ isDay: 1 }, { isDay: 0 }, { isDay: 0 }, { isDay: 1 }, { isDay: 0 }]), [[1, 3], [4, 5]]);
});

test('a pointer finds its hour, at both edges too', () => {
  const g = chartGeometry(hours, 'temperature', 800, 250);
  assert.equal(hourAt(g, g.x(0), 48), 0);
  assert.equal(hourAt(g, g.x(30), 48), 30);
  assert.equal(hourAt(g, -50, 48), 0);
  assert.equal(hourAt(g, 5000, 48), 47);
});

test('every measure draws, and one without figures does not', () => {
  for (const m of ['temperature', 'rain', 'wind']) {
    const { svg } = chartSvg(hours, m, 360, 210);
    assert.ok(!/NaN|undefined|Infinity/.test(svg), m);
  }
  assert.equal(chartSvg(hours, 'air', 360, 210), null);
});

test('the brief says where the day is going, the rain and what to wear', () => {
  const list = Array.from({ length: 24 }, (_, i) => ({ time: `2026-05-01T${String(i).padStart(2, '0')}:00`, temperature: 8 + 12 * Math.sin((Math.PI * i) / 24), gusts: 20 })).map((h) => ({ ...h, feels: h.temperature }));
  const hourly = { time: list.map((h) => h.time), precipitation_probability: list.map((_, i) => (i === 17 ? 80 : 0)), precipitation: list.map(() => 0), weather_code: list.map(() => 61) };
  const text = dayBrief(hourly, list.slice(6), '2026-05-01T06:10');
  assert.match(text, /^Warming to 20° by 12:00\. Rain from 17:00: take an umbrella\./);
  assert.equal(dayBrief(hourly, list.slice(20), '2026-05-01T20:00'), '', 'too little left to say');
  assert.equal(wear(-8, 0), 'Hat, gloves and your warmest coat.');
  assert.match(wear(6, 20), /layers/);
  assert.match(wear(26, 38), /water and shade/);
  assert.equal(wear(NaN, 3), '');
  assert.deepEqual([3, 9, 14, 19, 22].map(partOfDay), ['night', 'morning', 'afternoon', 'evening', 'night']);
});

test('between two hours the sky is between them', () => {
  const hourly = { time: ['2026-05-01T17:00', '2026-05-01T18:00'], temperature_2m: [20, 16], cloud_cover: [0, 100], weather_code: [0, 3], is_day: [1, 1] };
  const daily = { time: ['2026-05-01'], sunrise: ['2026-05-01T05:30'], sunset: ['2026-05-01T17:20'] };
  const half = conditionsAt(hourly, 0.5, daily);
  assert.equal(half.time, '2026-05-01T17:30');
  assert.equal(half.temperature_2m, 18);
  assert.equal(half.cloud_cover, 50);
  assert.equal(half.is_day, 0, 'the sun set at 17:20');
  assert.equal(conditionsAt(hourly, 9, daily).time, '2026-05-01T18:00', 'past the end stays at the end');
  assert.equal(conditionsAt({ time: [] }, 0), null);
});

test('several skies come in one request, and one that fails is left out', () => {
  const places = [{ name: 'A', latitude: 1, longitude: 2 }, { name: 'B', latitude: 3, longitude: 4 }];
  assert.equal(new URL(skiesQuery(places)).searchParams.get('latitude'), '1,3');
  const out = skiesFromResponse(places, [{ current: { temperature_2m: 5, weather_code: 0, is_day: 1 }, utc_offset_seconds: 3600 }, { error: true }]);
  assert.deepEqual(out.map((s) => s.place.name), ['A']);
  assert.equal(skiesFromResponse([places[0]], { current: { temperature_2m: 5 } }).length, 1, 'a single place comes back bare');
});

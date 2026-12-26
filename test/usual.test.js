import test from 'node:test';
import assert from 'node:assert/strict';
import { usualQueries, readYear, compareWithUsual, usualText, rankText, keptYears, keepYears } from '../src/usual.js';

const week = (highs) => ({ daily: { temperature_2m_max: highs } });
const years = (highs) => highs.map((h, i) => readYear(2016 + i, week([h, h, h, h, h, h, h])));

test('one small request a year, seven days round the date', () => {
  const q = usualQueries(31.558, 74.35, '2026-12-25');
  assert.equal(q.length, 10);
  assert.equal(q[0].year, 2025);
  const p = new URL(q[0].url).searchParams;
  assert.equal(p.get('start_date'), '2025-12-22');
  assert.equal(p.get('end_date'), '2025-12-28');
  assert.equal(p.get('latitude'), '31.56');
  assert.equal(new URL(usualQueries(0, 0, '2026-01-01')[0].url).searchParams.get('start_date'), '2024-12-29', 'across the new year');
  assert.match(usualQueries(0, 0, '2028-02-29')[0].url, /start_date=2027-02-25&end_date=2027-03-03/, 'a leap day uses the 28th in other years');
  assert.deepEqual(usualQueries(0, 0, 'soon'), []);
});

test('a year needs its own day and most of its week', () => {
  assert.deepEqual(readYear(2020, week([1, 2, 3, 10, 3, 2, 0])), { year: 2020, high: 10, week: 3 });
  assert.equal(readYear(2020, week([1, 2, 3, null, 3, 2, 0])), null);
  assert.equal(readYear(2020, week([null, null, null, 10, 3, 2, null])), null);
  assert.equal(readYear(2020, { error: true }), null);
});

test('today against those years', () => {
  const c = compareWithUsual(25, years([18, 19, 20, 21, 22, 20, 20, 19, 21, 30]));
  assert.equal(Math.round(c.usual), 21);
  assert.equal(c.warmerThan, 9);
  assert.equal(c.warmest.year, 2025);
  assert.equal(c.level, 'different');
  assert.match(usualText(c), /^is 4° warmer than this week usually is\. The average high is 21°\.$/);
  assert.equal(rankText(c), 'Warmer than 9 of the last 10 years on this date.');
  assert.match(usualText(compareWithUsual(31, years([20, 20, 20, 20, 20]))), /a long way from normal/);
  assert.match(usualText(compareWithUsual(12, years([20, 20, 20, 20, 20]))), /colder/);
  assert.match(usualText(compareWithUsual(20.5, years([20, 20, 20, 20, 20]))), /about what this week usually brings/);
});

test('the extremes say so, and too few years say nothing', () => {
  assert.equal(rankText(compareWithUsual(40, years([20, 21, 22, 20, 20]))), 'The warmest of the last 5 years on this date.');
  assert.equal(rankText(compareWithUsual(0, years([20, 21, 22, 20, 20]))), 'The coldest of the last 5 years on this date.');
  assert.equal(compareWithUsual(20, [...years([20, 21, 22]), null, null]), null);
  assert.equal(compareWithUsual(NaN, years([1, 2, 3, 4, 5])), null);
  assert.equal(usualText(null) + rankText(null), '');
});

test('several places keep their past years for the day, so going back asks nothing', () => {
  const lahore = '31.5,74.3,2026-12-25', karachi = '24.9,67.0,2026-12-25', ten = years([20, 21, 22, 20, 20]);
  let saved = keepYears(null, lahore, ten);
  saved = keepYears(saved, karachi, years([25, 26, 25, 24, 25]));
  assert.deepEqual(keptYears(saved, lahore), ten);
  assert.equal(keptYears(saved, karachi)[1].high, 26);
  assert.equal(keptYears(saved, '51.5,-0.1,2026-12-25'), null);
});

test('yesterday goes, and so does the oldest place when there are too many', () => {
  const ten = years([20, 21, 22, 20, 20]);
  let saved = keepYears(null, '1.0,1.0,2026-12-24', ten);
  for (let i = 0; i < 5; i++) saved = keepYears(saved, `${i}.0,2.0,2026-12-25`, ten, 3);
  assert.deepEqual(Object.keys(JSON.parse(saved)), ['2.0,2.0,2026-12-25', '3.0,2.0,2026-12-25', '4.0,2.0,2026-12-25']);
  for (const damaged of ['{', 'null', '[]', '{"x":3}', undefined]) {
    assert.equal(keptYears(damaged, 'x'), null);
    assert.ok(keptYears(keepYears(damaged, 'x,2026-12-25', ten), 'x,2026-12-25'));
  }
});

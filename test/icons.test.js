import test from 'node:test';
import assert from 'node:assert/strict';
import { icon, DRAWN, moonShape } from '../src/icons.js';
import { describeCode, moonPhase } from '../src/weather.js';

const CODES = [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99, 1234];
const TILES = ['🫁', '☀️', '🌅', '🌇', '💨', '☔', '🌡️', '💧', '👁️', '🧭', '☁️'];

test('every weather code, by day and by night, has its own drawing', () => {
  for (const code of CODES) {
    for (const isDay of [1, 0]) {
      const { icon: emoji } = describeCode(code, isDay);
      assert.ok(DRAWN.includes(emoji), `code ${code} (day ${isDay}) draws ${emoji}`);
      assert.match(icon(emoji), /^<svg [^>]*viewBox="0 0 24 24"[^>]*>.+<\/svg>$/);
    }
  }
});

test('every detail tile and every moon phase has a drawing', () => {
  const phases = Array.from({ length: 30 }, (_, day) => moonPhase(new Date(Date.UTC(2026, 11, 1 + day))).icon);
  for (const emoji of [...TILES, ...new Set(phases)]) assert.ok(DRAWN.includes(emoji), emoji);
});

test('icons are decoration unless given a label', () => {
  assert.match(icon('☀️'), /aria-hidden="true"/);
  const named = icon('☀️', { label: 'Clear <sky>' });
  assert.match(named, /role="img" aria-label="Clear sky"/);
  assert.doesNotMatch(named, /aria-hidden/);
  assert.match(icon('☀️', { className: 'wx wx-hero' }), /class="wx wx-hero"/);
});

test('an unknown emoji falls back to a cloud, not an error', () => {
  assert.equal(icon('🦄'), icon('❓'));
});

test('the moon is drawn in its real phase', () => {
  const lunation = 29.530588853;
  assert.equal(moonShape(0), '<circle cx="12" cy="12" r="7.5"/>', 'new moon: the outline only');
  assert.match(moonShape(lunation / 2), /^<circle [^>]*fill="currentColor"/, 'full moon: filled');
  // A quarter moon is lit on one half: the right while waxing, the left while waning.
  const first = moonShape(lunation / 4);
  const last = moonShape((lunation * 3) / 4);
  assert.match(first, /A7\.5 7\.5 0 0 1 12 19\.5/, 'waxing: lit limb on the right');
  assert.match(last, /A7\.5 7\.5 0 0 0 12 19\.5/, 'waning: lit limb on the left');
  // A quarter's terminator is a straight line (an ellipse with no width).
  assert.match(first, /A0 7\.5/);
  // A crescent is thinner than a gibbous moon: its terminator bows the other way.
  const crescent = moonShape(lunation * 0.1);
  const gibbous = moonShape(lunation * 0.4);
  assert.match(crescent, /0 0 0 12 4\.5z/);
  assert.match(gibbous, /0 0 1 12 4\.5z/);
  // The night sky icon follows the moon's age it is given.
  assert.equal(icon('🌙', { moonAge: 0 }), icon('🌑', { moonAge: 0 }));
  assert.notEqual(icon('🌙', { moonAge: 0 }), icon('🌙', { moonAge: lunation / 2 }));
});

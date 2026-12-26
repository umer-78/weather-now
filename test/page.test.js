import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1] ?? '';

test('the page has a strict Content-Security-Policy', () => {
  for (const d of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "script-src-attr 'none'"]) assert.ok(csp.includes(d), d);
  const script = csp.split(';').find((d) => d.trim().startsWith('script-src ')) ?? '';
  assert.ok(!/unsafe-inline|unsafe-eval/.test(script), 'no inline or eval scripts');
});

test('the only inline script is the import map, allowed by its hash', () => {
  // structured data for search engines is a data block: never run, so outside script-src
  const all = [...html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)];
  const data = all.filter((m) => /type="application\/ld\+json"/.test(m[1]));
  for (const m of data) assert.doesNotThrow(() => JSON.parse(m[2]), 'the structured data is valid JSON');
  const inline = all.filter((m) => !data.includes(m));
  assert.equal(inline.length, 1);
  assert.match(inline[0][1], /type="importmap"/);
  const hash = createHash('sha256').update(inline[0][2]).digest('base64');
  assert.ok(csp.includes(`'sha256-${hash}'`), 'CSP names the import map hash');
});

test('every host the code fetches from is in connect-src', () => {
  const src = ['app.js', 'weather.js', 'usual.js', 'globe.js', 'streets.js'].map((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')).join('\n');
  const connect = csp.split(';').find((d) => d.trim().startsWith('connect-src ')) ?? '';
  for (const host of ['api.open-meteo.com', 'geocoding-api.open-meteo.com', 'air-quality-api.open-meteo.com', 'archive-api.open-meteo.com', 'nominatim.openstreetmap.org']) {
    assert.ok(src.includes(host), `${host} is used`);
    assert.ok(connect.includes(`https://${host}`), `${host} is allowed`);
  }
});

test('the street map tiles need no key and are allowed by img-src', () => {
  const streets = readFileSync(new URL('../src/streets.js', import.meta.url), 'utf8');
  const tiles = streets.match(/const TILES = '([^']+)'/)?.[1] ?? '';
  assert.ok(!/key|token/i.test(tiles), 'no API key in the tile address');
  const images = csp.split(';').find((d) => d.trim().startsWith('img-src ')) ?? '';
  assert.ok(images.split(/\s+/).includes(new URL(tiles.replace(/[{}]/g, '')).origin), `${tiles} is allowed`);
});

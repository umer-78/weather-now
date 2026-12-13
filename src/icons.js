// Line icons for the weather, drawn in the page's own hand: thin strokes in the text
// colour, so they sit with the type instead of shouting like emoji. The forecast logic
// (weather.js) still names conditions by emoji, as its tests do; this turns those names
// into pictures. No DOM here: it returns SVG markup, and every icon is unit tested.

const CLOUD = 'M7 19h10.5a3.5 3.5 0 0 0 .4-6.98A5.5 5.5 0 0 0 7.3 10.6 4.25 4.25 0 0 0 7 19z';
const RAD = Math.PI / 180;
const r1 = (v) => Math.round(v * 100) / 100;

/** Short rays round a point, at the given angles (degrees, 0 = right, counting anticlockwise). */
function rays(cx, cy, inner, outer, angles) {
  return angles.map((a) => {
    const c = Math.cos(a * RAD);
    const s = -Math.sin(a * RAD);
    return `M${r1(cx + c * inner)} ${r1(cy + s * inner)}L${r1(cx + c * outer)} ${r1(cy + s * outer)}`;
  }).join('');
}
const sun = (cx, cy, r, angles = [0, 45, 90, 135, 180, 225, 270, 315]) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}"/><path d="${rays(cx, cy, r + 2, r + 3.6, angles)}"/>`;
const cloud = (dx = 0, dy = 0, k = 1) =>
  `<path d="${CLOUD}" transform="translate(${dx} ${dy}) scale(${k})" vector-effect="non-scaling-stroke"/>`;
// A small sun up to the right of a cloud, not overlapping it.
const peeking = () => sun(17, 6.5, 2.4, [0, 45, 90, 135, 315]);
const raised = () => cloud(0.6, -3.4, 0.92);

/** The moon at `age` days into its 29.53-day round: its outline, and the lit part filled. */
export function moonShape(age = 4, cx = 12, cy = 12, r = 7.5) {
  const f = ((age / 29.530588853) % 1 + 1) % 1;
  const lit = (1 - Math.cos(2 * Math.PI * f)) / 2; // how much of the disc is lit
  const ring = `<circle cx="${cx}" cy="${cy}" r="${r}"/>`;
  if (lit < 0.03) return ring;
  if (lit > 0.97) return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor" fill-opacity="0.9"/>`;
  const waxing = f < 0.5; // lit from the right while waxing
  const rx = r1(r * Math.abs(1 - 2 * lit)); // the terminator, an ellipse seen edge-on
  const top = `${cx} ${r1(cy - r)}`;
  const bottom = `${cx} ${r1(cy + r)}`;
  const crescent = lit < 0.5;
  // Down the lit limb, then back up along the terminator: it bows towards the lit side
  // in a crescent and away from it in a gibbous moon.
  const limb = waxing ? 1 : 0;
  const back = waxing ? (crescent ? 0 : 1) : (crescent ? 1 : 0);
  return `${ring}<path d="M${top}A${r} ${r} 0 0 ${limb} ${bottom}A${rx} ${r} 0 0 ${back} ${top}z" fill="currentColor" fill-opacity="0.9" stroke="none"/>`;
}

const drops = (n) => ({
  2: 'M9.5 18.6l-.9 2.4M14 18.6l-.9 2.4',
  3: 'M8 18.6l-1 2.6M12 18.6l-1 2.6M16 18.6l-1 2.6',
}[n]);
const flakes = '<path d="M8 19v2.6M6.9 19.65l2.2 1.3M6.9 20.95l2.2-1.3M16 19v2.6M14.9 19.65l2.2 1.3M14.9 20.95l2.2-1.3"/><circle cx="12" cy="21.2" r=".5" fill="currentColor"/>';

// What each emoji from weather.js (and the detail tiles) is drawn as.
const DRAW = {
  '☀️': () => sun(12, 12, 4.2),
  '🌙': (o) => moonShape(o.moonAge ?? 4),
  '🌤️': () => peeking() + cloud(-1.2, 1.4, 0.82),
  '⛅': () => peeking() + cloud(-0.6, 1, 0.86),
  '☁️': () => cloud(0, -0.5),
  '🌫️': () => '<path d="M4 9.5h11M7.5 13h12.5M4 16.5h12.5M9 20h7"/>',
  '🌦️': () => peeking() + cloud(-1, -2, 0.82) + `<path d="${drops(2)}"/>`,
  '🌧️': () => raised() + `<path d="${drops(3)}"/>`,
  '🌨️': () => raised() + flakes,
  '❄️': () => '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M10 4.6l2 1.6 2-1.6M10 19.4l2-1.6 2 1.6M4.9 10.4l2.4-.9-.4-2.5M17.1 13.6l2.4.9-.4 2.5M4.9 13.6l2.4.9-.4 2.5M17.1 10.4l2.4-.9-.4-2.5"/>',
  '⛈️': () => raised() + '<path d="M12.6 16.4l-2.1 3.3h3l-2.1 3.3"/>',
  '❓': () => cloud(0, -0.5),
  // the detail tiles
  '🫁': () => '<path d="M4 8.5h9.5a2.5 2.5 0 1 0-2.5-2.5M4 12.5h14a2.5 2.5 0 1 1-2.5 2.5M4 16.5h7"/><circle cx="19" cy="7" r="1" fill="currentColor"/>',
  '💨': () => '<path d="M3.5 9h10a2.5 2.5 0 1 0-2.5-2.5M3.5 13h14.5a2.5 2.5 0 1 1-2.5 2.5M3.5 17h8"/>',
  '☔': () => '<path d="M12 3.5c3.2 4.2 5.2 6.9 5.2 9.7a5.2 5.2 0 0 1-10.4 0c0-2.8 2-5.5 5.2-9.7z"/>',
  '💧': () => '<path d="M12 3.5c3.2 4.2 5.2 6.9 5.2 9.7a5.2 5.2 0 0 1-10.4 0c0-2.8 2-5.5 5.2-9.7z"/><path d="M9.6 13.6a2.5 2.5 0 0 0 2.4 2.4"/>',
  '🌡️': () => '<path d="M10 14.2V5a2 2 0 1 1 4 0v9.2a4 4 0 1 1-4 0z"/><path d="M12 9.5v7"/>',
  '👁️': () => '<path d="M2.5 12s3.6-6 9.5-6 9.5 6 9.5 6-3.6 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.6"/>',
  '🧭': () => '<path d="M4.4 16.5a8 8 0 1 1 15.2 0"/><path d="M12 14l3.6-4.4"/><circle cx="12" cy="14" r="1.2"/>',
  '🌅': () => '<path d="M3 18.5h18M7.5 18.5a4.5 4.5 0 0 1 9 0M12 3.5v6M9.6 6l2.4-2.5L14.4 6"/><path d="M4.6 13.5l1.5.8M19.4 13.5l-1.5.8"/>',
  '🌇': () => '<path d="M3 18.5h18M7.5 18.5a4.5 4.5 0 0 1 9 0M12 3.5v6M9.6 7l2.4 2.5L14.4 7"/><path d="M4.6 13.5l1.5.8M19.4 13.5l-1.5.8"/>',
};
// Each phase of the moon, as moonPhase() names it, at the middle of its eighth of the round.
['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'].forEach((emoji, i) => {
  DRAW[emoji] = (o) => moonShape(o.moonAge ?? (i * 29.530588853) / 8);
});

/** SVG markup for a condition or tile, by the emoji weather.js gives it. `label` makes it an
 *  image with a name; without one it is decoration, hidden from screen readers. */
export function icon(emoji, { label = '', moonAge, className = 'wx' } = {}) {
  const draw = DRAW[emoji] ?? DRAW['❓'];
  const a11y = label ? `role="img" aria-label="${String(label).replace(/[&<>"']/g, '')}"` : 'aria-hidden="true"';
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" ${a11y} focusable="false">${draw({ moonAge })}</svg>`;
}

/** Every emoji this module can draw. */
export const DRAWN = Object.keys(DRAW);

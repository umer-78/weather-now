# Weather Now

[![CI](https://github.com/umer-78/weather-now/actions/workflows/ci.yml/badge.svg)](https://github.com/umer-78/weather-now/actions/workflows/ci.yml)

[![Weather Now: the live demo](.github/preview.jpg)](https://umer-78.github.io/weather-now/)
![JavaScript](https://img.shields.io/badge/JavaScript-ES2022-f7df1e)
![No API key](https://img.shields.io/badge/API%20key-not%20required-brightgreen)
![License](https://img.shields.io/badge/license-MIT-green)

**Live:** https://umer-78.github.io/weather-now/

Live weather in a 3D world. The page opens on a field under the sky as it is at
that place now; scroll, and the camera lifts off, climbs through the clouds and
out into space, where the globe floats. Current conditions, the next 24 hours, a
10-day forecast and air quality, from [Open-Meteo](https://open-meteo.com/),
which needs no API key and no sign-up. No framework, no build step, no tracking.

![Screenshot](docs/screenshot.jpg)

<sub>Screenshot rendered with a fixed sample response so it looks the same every time.</sub>

## Features

- **A 3D world you fly through.** Behind the page is a landscape made in code:
  fields, hedgerows and woods, a road strung with power lines, hills and hazy
  mountains, with birds crossing on a fine day and town lights at night. Clouds
  stand in the air with real depth and cast moving shadows on the land. As you
  scroll, the camera flies up through them, over a sea of cloud and into space,
  where the world map waits; with reduced motion it stays still.
- **The real sky over the place on screen**, drawn with three.js's physically
  based model of sunlight in the air. The sun stands at its real height for
  that latitude, date and minute and crosses the view as the day goes on, then
  sinks through a long dusk; the moon rises and sets on its own hours in its
  real phase, among the stars (one moon: the sky's own). Sunlit clouds thicken
  with the cloud cover and drift with the real wind; under rain they spread into
  a low grey layer. Rain falls as hard as it is falling there, leans with the
  wind, and beads and runs down the glass; snow drifts and settles on the
  hills; storms throw forked lightning; mist hangs over the hills when
  visibility drops. The temperature shows too: a hot day hazes and shimmers, a
  freezing one frosts the window. Without WebGL the page keeps a still
  gradient in the same mood.
- **Any hour in the sky.** Point at an hour of the next 24, or a day of the ten
  (or tap it), and the sky shows that hour: the sun where it will be, and the
  clouds, rain, wind and warmth forecast. Esc or "Now" comes back.
- **Quiet, editorial design**: set in Inter with a thin, large temperature, a
  letterbox title as the page opens, line icons drawn for every kind of weather
  and every phase of the moon (no emoji), and the text on a soft shade over the
  3D world rather than in boxes. Places read the way people say them: "Tokyo,
  Japan", not "Tokyo, Tokyo, JP"
- City search with disambiguation (three Lahores? pick the right one), typed
  coordinates (`31.56, 74.35`), and "use my location" through the browser's
  geolocation — high accuracy, named with the town it found, and a warning when
  the browser can only place you roughly
- **Rain check**: the chance of rain this hour and when rain (or snow) is next likely, in the next 24 hours
- **Detail tiles**, as on a phone's weather app, each with what the number means: air quality (US AQI, PM2.5),
  UV with the WHO advice band, sunrise/sunset with the sun's place on its arc, wind on a compass with gusts,
  precipitation, feels-like (and why), humidity with the **dew point and comfort level**, visibility,
  pressure and whether it is rising or falling, cloud cover, and the moon's phase
- 24-hour strip that starts from **now**, not from midnight, with night-time icons after dark, rain chance,
  amount and wind for each hour
- 10-day forecast whose range bars share **one scale**, so days compare at a glance, with each day's
  rain chance, amount and strongest wind
- **3D world map**: drag the globe, zoom with the scroll wheel, a pinch, the + / −
  buttons or keys, and it stays sharp — once zoomed, the part of the world in view
  is redrawn at screen resolution. Keep zooming and it becomes an OpenStreetMap
  street map, down to single houses with every town's and street's name; zoom
  back out, or press the globe button, for the globe. Night lies across the
  globe where it is night now, with a soft band of dusk. Click anywhere, or on a city's name, for
  the weather there, named down to the street. The pin shows the place and its
  temperature, the caption the exact coordinates and the elevation the forecast
  was made for
- Stays current: an open tab reloads once its data is 15 minutes old, and shows when it was updated
- °C / °F toggle (wind and visibility follow: km/h or mph, km or miles), remembered along with your last place
- A layout that works on a phone

## What is tested

`src/weather.js` holds the logic with no DOM in it, so it can be tested with
Node's runner:

```bash
node --test      # 59 tests
```

Covering the WMO weather-code table, temperature conversion and rounding,
compass directions across all four quadrants and negative bearings, UV bands,
wind chill only applying when it is cold and windy, the "feels like" phrasing
rule (in °C and °F), night icons, UV bands on the rounded index, precipitation
amounts, range bars on a shared scale, wind in km/h or mph, the rain check (today
or tomorrow, rain or snow), air-quality bands, the moon's phase against known new
and full moons, the pressure trend, which sky to draw for each kind of weather
(clouds, rain, mist, night and golden hour from the measured amounts), typed coordinates,
naming a spot from OpenStreetMap at the map's zoom, place names (each part once,
the country in full), a drawing for every weather icon and the moon's lit side
for each phase, where the sun is overhead at the solstices and equinoxes, the globe maths (a click
maps back to the same coordinates, turning brings a place to face you, and the
sharp zoomed-in view lines up with the globe, across the date line too), and —
the one that
actually bit — the hourly list starting from the current hour rather than from
the first hour of the day.

## Run it

```bash
git clone https://github.com/umer-78/weather-now.git
cd weather-now
node --test
python3 -m http.server 8080
# open http://localhost:8080
```

## Notes

- Open-Meteo is free for non-commercial use and rate-limited; the page makes one
  forecast call per place, not one per render.
- Geolocation only runs when you press the button. The coordinates, rounded to
  about 100 m, go to Open-Meteo for the forecast and to OpenStreetMap's
  [Nominatim](https://nominatim.org/) for the town's name, and nowhere else.
  Names for spots clicked on the map come from Nominatim too, at most one
  lookup a second as its usage policy asks.
- The 3D world is `src/scenery.js` (land, trees, clouds, birds) under the sky in
  `src/sky.js`, which also flies the camera. It renders at a capped resolution, steps down on devices
  that cannot keep up, pauses when the tab is hidden and holds still for reduced
  motion; `src/mood.js` decides what it shows, and is tested.
- The font is Inter (SIL Open Font License, `assets/fonts`), served with the page.
- The street map is [Esri](https://www.esri.com/)'s free basemaps, which need no
  API key or account: a satellite view with roads and place names over it, or a
  street map (the layers button switches, and the page remembers the choice), named
  in English in most of the world, drawn with [Leaflet](https://leafletjs.com/)
  and loaded only when you first zoom in that far. Air quality comes from
  Open-Meteo's air-quality service; if it does not answer, the page leaves that
  tile out.
- The globe's coastlines and borders are Natural Earth (public domain) from the
  `world-atlas` package on jsDelivr, drawn with three.js; zoomed in, it switches
  to the finer 1:50m data. If the phone takes the GPU back under memory pressure
  the globe waits and draws again, and without WebGL the map card stays hidden
  and the rest of the page is unchanged.
- `localStorage` is wrapped in try/catch, so private mode degrades to "no saved
  place" instead of a blank page. A saved place is re-checked on load
  (`validPlace`): damaged or hand-edited data falls back to the default city.
- Responses are checked before drawing (`checkForecast`); a partial or error
  answer shows a plain message instead of a broken page, and a newer search
  cancels the request still loading (`AbortController`).
- **Content-Security-Policy:** scripts only from the site, the pinned jsDelivr
  CDN and the hash-pinned import map (no inline scripts or handlers); network
  access only to Open-Meteo, OpenStreetMap, Esri's map tiles and the CDN. `test/page.test.js`
  keeps the policy, the import-map hash and the hosts in step.
- The hourly strip and the ten days work from the keyboard: Tab to an hour or a
  day, Enter or Space to show it in the sky, Esc to come back to now.
- Forecasts are model output for a grid point near the place; local conditions
  can differ. Check your national weather service for warnings.

## License

[MIT](LICENSE)

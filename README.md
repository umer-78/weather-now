# Weather Now

[![CI](https://github.com/umer-78/weather-now/actions/workflows/ci.yml/badge.svg)](https://github.com/umer-78/weather-now/actions/workflows/ci.yml)

[![Weather Now: the live demo](.github/preview.jpg)](https://umer-78.github.io/weather-now/)
![JavaScript](https://img.shields.io/badge/JavaScript-ES2022-f7df1e)
![No API key](https://img.shields.io/badge/API%20key-not%20required-brightgreen)
![License](https://img.shields.io/badge/license-MIT-green)

**Live:** https://umer-78.github.io/weather-now/

Live weather in a 3D world. The page opens on a field under the sky as it is at
that place now; scroll, and the camera lifts off, climbs through the clouds and
out into space, where the globe floats. Forecasts, air quality and past years come
from [Open-Meteo](https://open-meteo.com/), which needs no API key and no sign-up.
No framework, no build step, no tracking.

## Decisions worth a look

- **No framework and no build step.** Eighteen small modules, served as they are. The rules
  live in files with no page in them, so Node's own test runner covers them.
- **A saved answer beats an error.** When the service is busy the page waits as long as it is
  told to, and otherwise shows the last good forecast with its time on it (`src/cache.js`).
- **Late answers are thrown away.** Search for a second city while the first is loading and
  only the second one is drawn.
- **The planner's scores are my own rules of thumb**, written out in `src/plan.js`, not an
  official index. It names what is in the way when nothing is good.

## Try this first

1. Press **Play the day**. The sun crosses, the clouds build, the rain arrives and night
   falls, as forecast for the next 24 hours. Drag the dial for any moment in the next two days.
2. Pick **Run**, **Laundry** or **Stargazing** under "When should I go out?".
3. Open another city's sky, or turn the globe and tap anywhere on Earth.

![The two-day chart, the planner and other cities' skies](docs/screenshot.jpg)
![On a phone](docs/phone.jpg)

<sub>Pictures rendered with a fixed sample forecast, so they look the same every time.</sub>

## Features

- **Play the day**: a dial runs the next two days through the 3D sky, ten minutes at a time
- **When should I go out?** Six activities, each scoring every hour of the next three days
- **Is this normal?** Today's high beside the same date in each of the last ten years
- **Two days as a chart**: temperature, rain, wind or air quality, with a cursor the sky follows
- **The day in a sentence**: "Warming to 22° by 15:00. Rain from 19:00: take an umbrella."
- **24 hours and 10 days**, on one scale, and any of them can be shown in the sky
- **Tiles that say what a number means**: air quality, UV, wind, dew point, pressure, sun and moon
- **A globe** to turn, with night where it is night; zoom in and it becomes an Esri street map
- **Search** by name or coordinates, "use my location", saved places, and six other cities' skies
- **°C or °F**, remembered with your last place, and a page that refreshes every 15 minutes

## Run it

```bash
git clone https://github.com/umer-78/weather-now.git
cd weather-now
node --test
python3 -m http.server 8080
# open http://localhost:8080
```

## What is tested

`node --test` runs 83 tests, with nothing to install:

| File | What it checks |
|---|---|
| `weather.test.js` | weather codes, units, wind and compass, "feels like", UV and air-quality bands, the rain check, the pressure trend, and an hourly list that starts now, not at midnight |
| `plan.test.js` | each activity's rules, stretches that never overlap, what is in the way when nothing is good |
| `usual.test.js` | the ten-year comparison: leap days, years with gaps, too few years to call anything usual, and what is kept for the day |
| `chart.test.js`, `mood.test.js` | the chart's geometry; which sky belongs to which weather, and the sky between two hours |
| `geo.test.js` | the globe: a click maps back to the same coordinates, also across the date line; where the sun stands at the solstices |
| `cache.test.js` | saved answers, waiting when the service is busy, full or damaged storage |
| `icons.test.js`, `page.test.js` | a drawing for every weather and moon phase; the content policy, its hash and the hosts it allows |

The live services are not called in the tests. Their answers are checked before anything is
drawn (`checkForecast`), and a partial one shows a plain message.

## How the 3D world works

Behind the page is a landscape made in code (`src/scenery.js`): fields, woods, a road with
power lines, hills, and clouds with real depth that cast moving shadows. Over it is three.js's
physically based model of sunlight in the air (`src/sky.js`). The sun stands at its real height
for that latitude, date and minute, and the moon keeps its own hours and phase. Clouds, rain,
snow, mist, lightning, heat haze and frost follow the forecast, by rules in `src/mood.js` that
are tested.

Scroll, and the camera climbs through the clouds into space, where the globe floats. Its
coastlines are Natural Earth, redrawn at screen resolution as you zoom, until it hands over to
the street map.

It draws at a capped resolution, steps down on devices that cannot keep up, stops when the tab
is hidden, and holds still for reduced motion. Without WebGL the page keeps a still gradient in
the same mood, and the map card stays hidden.

## Notes

- Open-Meteo is free for non-commercial use and rate-limited; the page makes one
  forecast call per place, not one per render, one call for all the other cities together, and
  ten small ones for the past years, only when that section is near. Those are kept for the day, for
  the last eight places.
- Geolocation only runs when you press the button. The coordinates, rounded to
  about 100 m, go to Open-Meteo for the forecast and to OpenStreetMap's
  [Nominatim](https://nominatim.org/) for the town's name, and nowhere else.
  Names for spots clicked on the map come from Nominatim too, at most one
  lookup a second as its usage policy asks.
- The font is Inter (SIL Open Font License, `assets/fonts`), served with the page.
- The street map is [Esri](https://www.esri.com/)'s free basemaps, which need no
  API key or account: a satellite view with roads and place names over it, or a
  street map (the layers button switches, and the page remembers the choice), named
  in English in most of the world, drawn with [Leaflet](https://leafletjs.com/)
  and loaded only when you first zoom in that far. Air quality comes from
  Open-Meteo's air-quality service; if it does not answer, the page leaves that
  tile out.
- Borders and coastlines come from the `world-atlas` package on jsDelivr (Natural Earth, public
  domain); zoomed in, the globe switches to the finer 1:50m data.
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

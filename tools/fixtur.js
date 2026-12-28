// Zeichnet echte Antworten für die 20 Startgebiete auf (tests/fixturen). Nur bei Bedarf laufen lassen: kostet Abrufe bei Open-Meteo.
const fs = require('node:fs'), path = require('node:path');
require('../gebiete.js');
const L = GEBIETE_START, basis = (h) => 'https://api.open-meteo.com/v1/forecast?latitude=' + L.map((g) => g.lat) + '&longitude=' + L.map((g) => g.lon) + '&elevation=' + L.map((g) => g[h]) + '&past_days=14&forecast_days=16&timezone=Europe%2FBerlin&timeformat=unixtime&';
(async () => {
  const jetzt = Date.now();
  const berg = await (await fetch(basis('berg') + 'hourly=snowfall,temperature_2m,freezing_level_height&daily=weather_code,temperature_2m_max,temperature_2m_min,wind_gusts_10m_max,sunshine_duration')).json();
  const tal = await (await fetch(basis('tal') + 'hourly=snowfall,temperature_2m')).json();
  fs.writeFileSync(path.join(__dirname, '../tests/fixturen/werte.json'), JSON.stringify({ jetzt, berg, tal }));
  console.log(berg.length, tal.length, new Date(berg[0].hourly.time[0] * 1000).toISOString(), new Date(berg[0].daily.time[0] * 1000).toISOString(), 'Lücken Nullgrad', berg[0].hourly.freezing_level_height.filter((x) => x == null).length, 'Lücken Schnee', berg.map((b) => b.hourly.snowfall.filter((x) => x == null).length).join());
})();

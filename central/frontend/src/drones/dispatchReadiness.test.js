import assert from "node:assert/strict";
import test from "node:test";
import { distanceKm, evaluateFlightWeather, fetchLocalWeather } from "./dispatchReadiness.js";

test("Open-Meteo current readings are requested for the incident coordinates and normalized", async () => {
  let requestUrl;
  const weather = await fetchLocalWeather({ latitude: 38.72, longitude: -9.14 }, {
    fetchImpl: async (url, options) => {
      requestUrl = url;
      assert.equal(options.headers.Accept, "application/json");
      return { ok: true, json: async () => ({ timezone: "UTC", latitude: 38.7, longitude: -9.1,
        current: { temperature_2m: 18.5, relative_humidity_2m: 62, precipitation: 0.2, weather_code: 61,
          wind_speed_10m: 14, wind_gusts_10m: 21, visibility: 4500, time: "2026-12-11T13:00" } }) };
    },
  });
  assert.equal(requestUrl.searchParams.get("latitude"), "38.72");
  assert.equal(requestUrl.searchParams.get("longitude"), "-9.14");
  assert.match(requestUrl.searchParams.get("current"), /wind_gusts_10m/);
  assert.deepEqual([weather.temperatureC, weather.humidityPct, weather.windKmh, weather.gustKmh, weather.precipitationMm, weather.visibilityM], [18.5, 62, 14, 21, 0.2, 4500]);
  assert.equal(weather.description, "Chuva ligeira");
  assert.equal(evaluateFlightWeather(weather).status, "caution");
});

test("Open-Meteo errors and missing coordinates are surfaced", async () => {
  await assert.rejects(fetchLocalWeather(null), /coordenadas GPS válidas/);
  await assert.rejects(fetchLocalWeather({ latitude: 38, longitude: -9 }, { fetchImpl: async () => ({ ok: false, status: 503 }) }), /HTTP 503/);
  await assert.rejects(fetchLocalWeather({ latitude: 38, longitude: -9 }, { fetchImpl: async () => ({ ok: true, json: async () => ({ error: true, reason: "Limite" }) }) }), /Limite/);
});

test("weather assessment returns GO, warning, NO-GO and unknown according to live readings", () => {
  assert.equal(evaluateFlightWeather({ windKmh: 6, gustKmh: 10, precipitationMm: 0, visibilityM: 9000 }).status, "go");
  assert.equal(evaluateFlightWeather({ windKmh: 16, gustKmh: 18, precipitationMm: 0, visibilityM: 5000 }).status, "caution");
  assert.equal(evaluateFlightWeather({ windKmh: 24, gustKmh: 35, precipitationMm: 2.4, visibilityM: 800 }).status, "no-go");
  assert.equal(evaluateFlightWeather({ windKmh: 8, gustKmh: 12, precipitationMm: 0, visibilityM: 9000, weatherCode: 95 }).status, "no-go");
  assert.equal(evaluateFlightWeather(null).status, "unknown");
});

test("distance is estimated only when both GPS positions are valid", () => {
  assert.ok(distanceKm({ latitude: 38.7223, longitude: -9.1393 }, { latitude: 38.7369, longitude: -9.1427 }) > 1.5);
  assert.equal(distanceKm(null, { latitude: 38, longitude: -9 }), null);
});


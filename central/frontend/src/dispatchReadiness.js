const weatherDescriptions = new Map([
  [0, "Céu limpo"], [1, "Maioritariamente limpo"], [2, "Parcialmente nublado"], [3, "Encoberto"],
  [45, "Nevoeiro"], [48, "Nevoeiro com gelo"], [51, "Chuvisco ligeiro"], [53, "Chuvisco moderado"], [55, "Chuvisco intenso"],
  [56, "Chuvisco gelado ligeiro"], [57, "Chuvisco gelado intenso"], [61, "Chuva ligeira"], [63, "Chuva moderada"], [65, "Chuva intensa"],
  [66, "Chuva gelada ligeira"], [67, "Chuva gelada intensa"], [71, "Neve ligeira"], [73, "Neve moderada"], [75, "Neve intensa"],
  [77, "Grãos de neve"], [80, "Aguaceiros ligeiros"], [81, "Aguaceiros moderados"], [82, "Aguaceiros intensos"],
  [85, "Aguaceiros de neve ligeiros"], [86, "Aguaceiros de neve intensos"], [95, "Trovoada"], [96, "Trovoada com granizo ligeiro"], [99, "Trovoada com granizo intenso"],
]);

export async function fetchLocalWeather(location, { signal, fetchImpl = fetch } = {}) {
  if (!Number.isFinite(location?.latitude) || !Number.isFinite(location?.longitude)) {
    throw new Error("O incidente não tem coordenadas GPS válidas.");
  }
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({
    latitude: String(location.latitude), longitude: String(location.longitude),
    current: "temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,visibility",
    wind_speed_unit: "kmh", timezone: "UTC", forecast_days: "1",
  }).toString();
  const response = await fetchImpl(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Open-Meteo indisponível (HTTP ${response.status}).`);
  const payload = await response.json();
  if (payload.error) throw new Error(payload.reason ?? "A API meteorológica devolveu um erro.");
  const current = payload.current;
  const fields = ["temperature_2m", "relative_humidity_2m", "precipitation", "weather_code", "wind_speed_10m", "wind_gusts_10m", "visibility"];
  if (!current || fields.some(field => !Number.isFinite(current[field]))) {
    throw new Error("A resposta meteorológica não contém todas as leituras necessárias.");
  }
  return {
    temperatureC: current.temperature_2m,
    humidityPct: current.relative_humidity_2m,
    precipitationMm: current.precipitation,
    weatherCode: current.weather_code,
    description: weatherDescriptions.get(current.weather_code) ?? "Condição meteorológica variável",
    windKmh: current.wind_speed_10m,
    gustKmh: current.wind_gusts_10m,
    visibilityM: current.visibility,
    observedAt: current.time,
    timezone: payload.timezone ?? "UTC",
    modelLatitude: payload.latitude,
    modelLongitude: payload.longitude,
  };
}

export function evaluateFlightWeather(weather) {
  if (!weather || !Number.isFinite(weather.windKmh) || !Number.isFinite(weather.gustKmh) ||
      !Number.isFinite(weather.precipitationMm) || !Number.isFinite(weather.visibilityM)) {
    return { status: "unknown", label: "Por avaliar", reasons: ["Dados meteorológicos incompletos."] };
  }
  const reasons = [];
  const severeWeatherCode = [56, 57, 66, 67, 75, 82, 86, 95, 96, 99].includes(weather.weatherCode);
  const adverseWeatherCode = Number.isFinite(weather.weatherCode) && weather.weatherCode >= 45;
  if (weather.windKmh >= 20 || weather.gustKmh >= 30 || weather.precipitationMm >= 2 || weather.visibilityM < 1000 || severeWeatherCode) {
    if (weather.windKmh >= 20) reasons.push(`Vento de ${weather.windKmh} km/h acima do limite configurado.`);
    if (weather.gustKmh >= 30) reasons.push(`Rajadas de ${weather.gustKmh} km/h elevam o risco.`);
    if (weather.precipitationMm >= 2) reasons.push("Precipitação intensa nas condições atuais.");
    if (weather.visibilityM < 1000) reasons.push("Visibilidade inferior a 1 km.");
    if (severeWeatherCode) reasons.push("O código meteorológico indica trovoada, gelo ou precipitação severa.");
    return { status: "no-go", label: "NO-GO · risco elevado", reasons };
  }
  if (weather.windKmh >= 15 || weather.gustKmh >= 20 || weather.precipitationMm > 0 || weather.visibilityM < 3000 || adverseWeatherCode) {
    if (weather.windKmh >= 15) reasons.push(`Vento de ${weather.windKmh} km/h próximo ou acima do limite de atenção.`);
    if (weather.gustKmh >= 20) reasons.push("Rajadas moderadas; avaliar antes de descolar.");
    if (weather.precipitationMm > 0) reasons.push("Existe precipitação nas condições atuais.");
    if (weather.visibilityM < 3000) reasons.push("Visibilidade reduzida.");
    if (adverseWeatherCode && !severeWeatherCode) reasons.push("O código meteorológico indica nevoeiro ou precipitação.");
    return { status: "caution", label: "ALERTA · verificar condições", reasons };
  }
  return { status: "go", label: "GO · condições favoráveis", reasons: ["Vento fraco, sem precipitação e visibilidade adequada nas leituras atuais."] };
}

export function distanceKm(from, to) {
  if (![from?.latitude, from?.longitude, to?.latitude, to?.longitude].every(Number.isFinite)) return null;
  const radians = value => value * Math.PI / 180;
  const dLat = radians(to.latitude - from.latitude), dLon = radians(to.longitude - from.longitude);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

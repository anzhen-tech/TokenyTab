// Weather from Open-Meteo (free, no key): geocode the city, then current conditions + 7-day forecast.
import { kvGet, kvSet } from "../db";

export interface WeatherDay {
	date: string;
	code: number;
	max: number;
	min: number;
	rain: number;
}

export interface WeatherHour {
	/** Local time, "YYYY-MM-DDTHH:MM". */
	time: string;
	code: number;
	temp: number;
	rain: number;
}

export interface Weather {
	city: string;
	at: number;
	temp: number;
	feels: number;
	code: number;
	humidity: number;
	wind: number;
	days: WeatherDay[];
	/** Next 24 hours from the current hour; absent in snapshots cached before it was fetched. */
	hours?: WeatherHour[];
}

const CODES: [number[], string, string][] = [
	[[0], "晴", "☀️"],
	[[1, 2], "多云", "⛅"],
	[[3], "阴", "☁️"],
	[[45, 48], "雾", "🌫️"],
	[[51, 53, 55, 56, 57], "毛毛雨", "🌦️"],
	[[61, 63, 65, 66, 67, 80, 81, 82], "雨", "🌧️"],
	[[71, 73, 75, 77, 85, 86], "雪", "🌨️"],
	[[95, 96, 99], "雷雨", "⛈️"],
];

export function describeWeather(code: number): { text: string; icon: string } {
	const hit = CODES.find(([codes]) => codes.includes(code));
	return hit ? { text: hit[1], icon: hit[2] } : { text: "—", icon: "🌡️" };
}

const TTL = 30 * 60_000;

export async function getWeather(city: string, options: { force?: boolean; signal?: AbortSignal } = {}): Promise<Weather> {
	const key = `weather:${city}`;
	if (!options.force) {
		const cached = await kvGet<Weather>(key);
		if (cached && Date.now() - cached.at < TTL) return cached;
	}
	const geo = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=zh`, { signal: options.signal });
	if (!geo.ok) throw new Error(`城市查询失败 ${geo.status}`);
	// Open-Meteo geocoding response; only `results` is read.
	const geoData: { results?: { name: string; latitude: number; longitude: number }[] } = await geo.json();
	const place = geoData.results?.[0];
	if (!place) throw new Error(`找不到城市：${city}`);
	const url = new URL("https://api.open-meteo.com/v1/forecast");
	url.search = new URLSearchParams({
		latitude: String(place.latitude),
		longitude: String(place.longitude),
		current: "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m",
		daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
		hourly: "temperature_2m,weather_code,precipitation_probability",
		timezone: "auto",
		forecast_days: "7",
	}).toString();
	const res = await fetch(url, { signal: options.signal });
	if (!res.ok) throw new Error(`天气请求失败 ${res.status}`);
	const d = (await res.json()) as {
		current: { time: string; temperature_2m: number; apparent_temperature: number; relative_humidity_2m: number; weather_code: number; wind_speed_10m: number };
		daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: number[] };
		hourly: { time: string[]; temperature_2m: number[]; weather_code: number[]; precipitation_probability: number[] };
	};
	// Hourly series start at local midnight; keep the 24 hours from the current one.
	const hour = d.current.time.slice(0, 13);
	const from = Math.max(0, d.hourly.time.findIndex((t) => t.slice(0, 13) >= hour));
	const weather: Weather = {
		city: place.name,
		at: Date.now(),
		temp: Math.round(d.current.temperature_2m),
		feels: Math.round(d.current.apparent_temperature),
		code: d.current.weather_code,
		humidity: d.current.relative_humidity_2m,
		wind: Math.round(d.current.wind_speed_10m),
		days: d.daily.time.map((date, i) => ({
			date,
			code: d.daily.weather_code[i],
			max: Math.round(d.daily.temperature_2m_max[i]),
			min: Math.round(d.daily.temperature_2m_min[i]),
			rain: d.daily.precipitation_probability_max[i] ?? 0,
		})),
		hours: d.hourly.time.slice(from, from + 24).map((time, k) => ({
			time,
			code: d.hourly.weather_code[from + k],
			temp: Math.round(d.hourly.temperature_2m[from + k]),
			rain: d.hourly.precipitation_probability[from + k] ?? 0,
		})),
	};
	await kvSet(key, weather);
	return weather;
}

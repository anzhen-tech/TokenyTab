// 天气: the condition icon is the card's mark (one icon, not two), the temperature is the hero, and the forecast is a
// calm strip of equal columns. Line icons tinted per condition replace emoji, which render at uneven weights.
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Droplets, type LucideIcon, Moon, RotateCw, Sun, Umbrella, Wind } from "lucide-react";
import { useEffect, useState } from "react";
import { describeWeather, getWeather, type Weather } from "../../shared/features/weather";
import { useAsyncAction, useSettings } from "../hooks";
import { CardFrame, IconButton, Status } from "./CardFrame";
import { useBodyHeight } from "./parts";
import "./weather.css";

type Sky = "clear" | "partly" | "cloudy" | "fog" | "drizzle" | "rain" | "snow" | "storm";

/** WMO weather code → icon family. */
function skyOf(code: number): Sky {
	if (code === 0) return "clear";
	if (code <= 2) return "partly";
	if (code === 45 || code === 48) return "fog";
	if (code >= 51 && code <= 57) return "drizzle";
	if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
	if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
	if (code >= 95) return "storm";
	return "cloudy";
}

const ICONS: Record<Sky, [day: LucideIcon, night: LucideIcon]> = {
	clear: [Sun, Moon],
	partly: [CloudSun, CloudMoon],
	cloudy: [Cloud, Cloud],
	fog: [CloudFog, CloudFog],
	drizzle: [CloudDrizzle, CloudDrizzle],
	rain: [CloudRain, CloudRain],
	snow: [CloudSnow, CloudSnow],
	storm: [CloudLightning, CloudLightning],
};

/** 18:00–06:00 local, from a forecast hour ("YYYY-MM-DDTHH:MM") or the clock. */
const isNight = (time?: string) => {
	const h = time ? Number(time.slice(11, 13)) : new Date().getHours();
	return h < 6 || h >= 18;
};

/** Colour class for a condition: `--sky` drives the icon and the mark's tint. */
const skyClass = (code: number, night: boolean) => {
	const sky = skyOf(code);
	return `sky-${sky}${night && (sky === "clear" || sky === "partly") ? " night" : ""}`;
};

function SkyIcon({ code, night = false }: { code: number; night?: boolean }) {
	const Glyph = ICONS[skyOf(code)][night ? 1 : 0];
	return <Glyph className={`sky ${skyClass(code, night)}`} strokeWidth={1.75} aria-hidden />;
}

const weekday = (date: string, i: number) => (i === 0 ? "今天" : i === 1 ? "明天" : new Date(`${date}T00:00`).toLocaleDateString("zh-CN", { weekday: "short" }));

/**
 * Three densities from the tile body height: short (导航 row: now on the left, days on the right), normal (now above a
 * days strip) and roomy (tall tiles, 放大, chat: hourly strip plus the 7-day list with temperature ranges).
 */
export function WeatherCard() {
	const { city } = useSettings();
	const [weather, setWeather] = useState<Weather>();
	const action = useAsyncAction();
	const [boxRef, height] = useBodyHeight();
	const mode = height >= 300 ? "roomy" : height < 150 ? "short" : "normal";
	const load = (force: boolean) => action.run(async (signal) => setWeather(await getWeather(city, { force, signal })));

	useEffect(() => {
		void load(false);
	}, [city]);

	const days = weather?.days ?? [];
	const [today, tomorrow] = days;
	const night = isNight(weather?.hours?.[0]?.time);
	const alert = tomorrow && tomorrow.rain >= 50 ? `明天${describeWeather(tomorrow.code).text}，记得带伞` : today && today.rain >= 50 ? `今天降水概率 ${today.rain}%，记得带伞` : "";
	const lo = Math.min(...days.map((d) => d.min));
	const span = Math.max(...days.map((d) => d.max)) - lo || 1;

	return (
		<CardFrame
			icon="sun"
			tone="yellow"
			badge={
				weather && (
					<span className={`w-icon wx-mark ${skyClass(weather.code, night)}`}>
						<SkyIcon code={weather.code} night={night} />
					</span>
				)
			}
			title={weather?.city ?? city}
			subtitle={
				!weather ? (
					"实时天气"
				) : alert ? (
					<span className="wx-alert">
						<Umbrella className="i s" />
						{alert}
					</span>
				) : (
					`体感 ${weather.feels}° · 湿度 ${weather.humidity}%`
				)
			}
			actions={<IconButton icon={RotateCw} label="刷新" disabled={action.busy} onClick={() => load(true)} />}
		>
			<Status action={weather ? { ...action, busy: false } : action} label="正在获取天气…" />
			{weather && (
				<div ref={boxRef} className={`wx ${mode}`}>
					<div className="wx-now">
						<span className="wx-deg">{weather.temp}°</span>
						<span className="wx-cond">
							<b>{describeWeather(weather.code).text}</b>
							{today && (
								<span className="wx-lohi">
									{today.min}° ~ {today.max}°
								</span>
							)}
						</span>
						<span className="wx-extra">
							<span title="风速">
								<Wind className="i" />
								<b>{weather.wind}</b> km/h
							</span>
							{today && (
								<span title="今天降水概率">
									<Droplets className="i" />
									<b>{today.rain}%</b>
								</span>
							)}
						</span>
					</div>

					{mode === "roomy" && weather.hours && weather.hours.length > 0 && (
						<div className="wx-hours">
							{weather.hours.map((h, i) => (
								<div key={h.time} className="wx-h" title={`${h.time.slice(11, 16)} ${describeWeather(h.code).text} ${h.temp}° · 降水 ${h.rain}%`}>
									<span className="wx-wd">{i === 0 ? "现在" : `${Number(h.time.slice(11, 13))}时`}</span>
									<SkyIcon code={h.code} night={isNight(h.time)} />
									<b>{h.temp}°</b>
								</div>
							))}
						</div>
					)}

					{mode === "roomy" ? (
						<div className="wx-week">
							{days.map((d, i) => (
								<div key={d.date} className="wx-row" title={`${describeWeather(d.code).text} ${d.min}° ~ ${d.max}° · 降水 ${d.rain}%`}>
									<span className="wx-row-day">{weekday(d.date, i)}</span>
									<SkyIcon code={d.code} />
									<span className="wx-row-rain">{d.rain >= 30 ? `${d.rain}%` : ""}</span>
									<span className="wx-row-min">{d.min}°</span>
									<span className="wx-range">
										<span style={{ left: `${((d.min - lo) / span) * 100}%`, right: `${100 - ((d.max - lo) / span) * 100}%` }} />
									</span>
									<b className="wx-row-max">{d.max}°</b>
								</div>
							))}
						</div>
					) : (
						<div className="wx-days">
							{days.slice(1).map((d, i) => (
								<div key={d.date} className="wx-day" title={`${describeWeather(d.code).text} ${d.min}° ~ ${d.max}° · 降水 ${d.rain}%`}>
									<span className="wx-wd">{weekday(d.date, i + 1)}</span>
									<SkyIcon code={d.code} />
									<b className="wx-max">{d.max}°</b>
									<span className="wx-min">{d.min}°</span>
								</div>
							))}
						</div>
					)}
				</div>
			)}
		</CardFrame>
	);
}

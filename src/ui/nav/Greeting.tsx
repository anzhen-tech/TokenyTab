import { useEffect, useLayoutEffect, useState } from "react";
import { getAll } from "../../shared/db";
import { describeWeather, getWeather, type Weather } from "../../shared/features/weather";
import { today } from "../../shared/settings";
import type { Task } from "../../shared/types";
import { useSettings, useStoreQuery } from "../hooks";

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const WEATHER_REFRESH_MS = 30 * 60_000;

function useMinuteClock(): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 60_000);
		return () => clearInterval(timer);
	}, []);
	return now;
}

function salutation(hour: number): string {
	if (hour >= 5 && hour < 12) return "早上好";
	if (hour >= 12 && hour < 18) return "下午好";
	return "晚上好";
}

function taskSummary(tasks: Task[]): string {
	const day = today();
	const open = tasks.filter((t) => !t.done);
	const planned = open.filter((t) => t.plannedFor === day);
	const base = planned.length ? planned : open;
	const urgent = base.filter((t) => t.priority === 1).length;
	const extra = urgent ? `，${urgent} 件重要紧急` : "";
	if (planned.length) return `今天计划 ${planned.length} 件事${extra}`;
	if (open.length) return `${open.length} 件待办${extra}`;
	return "今天没有待办";
}

/** `.hello`: time-of-day greeting, then date · today's tasks · weather. Clicking toggles 简洁模式. */
export function Greeting({ onLayout, minimal, onToggleMinimal }: { onLayout: () => void; minimal?: boolean; onToggleMinimal?: () => void }) {
	const settings = useSettings();
	const tasks = useStoreQuery(["tasks"], () => getAll("tasks"), [] as Task[]);
	const now = useMinuteClock();
	const [weather, setWeather] = useState<Weather>();
	const city = settings.city.trim();
	const weatherSlot = Math.floor(now / WEATHER_REFRESH_MS);

	useEffect(() => {
		if (!city) {
			setWeather(undefined);
			return;
		}
		const controller = new AbortController();
		getWeather(city, { signal: controller.signal }).then(
			(w) => !controller.signal.aborted && setWeather(w),
			() => !controller.signal.aborted && setWeather(undefined),
		);
		return () => controller.abort();
	}, [city, weatherSlot]);

	const date = new Date(now);
	const name = settings.userName.trim();
	const title = `${salutation(date.getHours())}${name ? `，${name}` : ""}`;
	const parts = [`${date.getMonth() + 1}月${date.getDate()}日 ${WEEKDAYS[date.getDay()]}`, taskSummary(tasks)];
	if (weather) parts.push(`${weather.city} ${weather.temp}° ${describeWeather(weather.code).text}`);
	const line = parts.join(" · ");

	useLayoutEffect(onLayout, [title, line]);

	return (
		<div
			className="hello"
			role="button"
			tabIndex={0}
			aria-pressed={!!minimal}
			title={minimal ? "点击退出简洁模式" : "点击切换简洁模式"}
			onClick={onToggleMinimal}
			onKeyDown={(e) => {
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					onToggleMinimal?.();
				}
			}}
		>
			<h1>{title}</h1>
			<p>{line}</p>
		</div>
	);
}

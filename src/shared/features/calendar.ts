// Calendar data for the 日历 / 摸鱼 / 倒数日 cards: local-date math, China's public holidays (official notices
// for 2026 and 2027) and the lunar calendar. Intl's "chinese" calendar is off by a day around some new moons
// (ICU puts 2027's 春节 on Feb 7), so lunar dates come from the classic month-length table instead.
import { today } from "../settings";

/** Local midnight of a YYYY-MM-DD key. */
export function parseDateKey(key: string): Date {
	const [y, m, d] = key.split("-").map(Number);
	return new Date(y, m - 1, d);
}

/** Whole calendar days from `from` to `to` (negative when `to` is earlier); DST-safe. */
export function daysBetween(from: string, to: string): number {
	const [a, b] = [from, to].map((k) => {
		const [y, m, d] = k.split("-").map(Number);
		return Date.UTC(y, m - 1, d);
	});
	return Math.round((b - a) / 86400_000);
}

export function addDays(key: string, n: number): string {
	const d = parseDateKey(key);
	d.setDate(d.getDate() + n);
	return today(d);
}

// ── public holidays ──

export interface Holiday {
	name: string;
	/** First and last day off, inclusive. */
	from: string;
	to: string;
	/** Weekend days that become workdays (调休上班). */
	work: string[];
}

const HOLIDAYS: Holiday[] = [
	{ name: "元旦", from: "2026-01-01", to: "2026-01-03", work: ["2026-01-04"] },
	{ name: "春节", from: "2026-02-15", to: "2026-02-23", work: ["2026-02-14", "2026-02-28"] },
	{ name: "清明节", from: "2026-04-04", to: "2026-04-06", work: [] },
	{ name: "劳动节", from: "2026-05-01", to: "2026-05-05", work: ["2026-05-09"] },
	{ name: "端午节", from: "2026-06-19", to: "2026-06-21", work: [] },
	{ name: "中秋节", from: "2026-09-25", to: "2026-09-27", work: [] },
	{ name: "国庆节", from: "2026-10-01", to: "2026-10-07", work: ["2026-09-20", "2026-10-10"] },
	{ name: "元旦", from: "2027-01-01", to: "2027-01-03", work: [] },
	{ name: "春节", from: "2027-02-05", to: "2027-02-13", work: ["2027-01-31", "2027-02-14"] },
	{ name: "清明节", from: "2027-04-03", to: "2027-04-05", work: [] },
	{ name: "劳动节", from: "2027-05-01", to: "2027-05-05", work: ["2027-05-08"] },
	{ name: "端午节", from: "2027-06-09", to: "2027-06-09", work: [] },
	{ name: "中秋节", from: "2027-09-15", to: "2027-09-15", work: [] },
	{ name: "国庆节", from: "2027-10-01", to: "2027-10-07", work: ["2027-09-26", "2027-10-09"] },
];

/** "off" = public holiday, "work" = 调休 workday on a weekend; undefined = an ordinary day. */
export function holidayOf(key: string): { kind: "off" | "work"; name: string } | undefined {
	for (const h of HOLIDAYS) {
		if (key >= h.from && key <= h.to) return { kind: "off", name: h.name };
		if (h.work.includes(key)) return { kind: "work", name: h.name };
	}
	return undefined;
}

export function isWorkday(key: string): boolean {
	const special = holidayOf(key);
	if (special) return special.kind === "work";
	const day = parseDateKey(key).getDay();
	return day !== 0 && day !== 6;
}

/** The next public holiday that has not ended yet (the current one while it runs). */
export function nextHoliday(key: string): Holiday | undefined {
	return HOLIDAYS.find((h) => h.to >= key);
}

/** Public holidays that have not ended by `key`, earliest first. */
export function upcomingHolidays(key: string, limit: number): Holiday[] {
	return HOLIDAYS.filter((h) => h.to >= key).slice(0, limit);
}

/** The last day the holiday table covers; later dates have no 放假 / 调休 data yet. */
export const HOLIDAYS_UNTIL = HOLIDAYS[HOLIDAYS.length - 1].to;

// ── lunar calendar ──

/**
 * Lunar years 2000–2099. Bits 4–15: big (30-day) months 1–12 from the high bit; bits 0–3: leap month (0 = none);
 * bit 16: the leap month is big.
 */
const LUNAR_INFO = [
	0x0c960, 0x0d954, 0x0d4a0, 0x0da50, 0x07552, 0x056a0, 0x0abb7, 0x025d0, 0x092d0, 0x0cab5,
	0x0a950, 0x0b4a0, 0x0baa4, 0x0ad50, 0x055d9, 0x04ba0, 0x0a5b0, 0x15176, 0x052b0, 0x0a930,
	0x07954, 0x06aa0, 0x0ad50, 0x05b52, 0x04b60, 0x0a6e6, 0x0a4e0, 0x0d260, 0x0ea65, 0x0d530,
	0x05aa0, 0x076a3, 0x096d0, 0x04afb, 0x04ad0, 0x0a4d0, 0x1d0b6, 0x0d250, 0x0d520, 0x0dd45,
	0x0b5a0, 0x056d0, 0x055b2, 0x049b0, 0x0a577, 0x0a4b0, 0x0aa50, 0x1b255, 0x06d20, 0x0ada0,
	0x14b63, 0x09370, 0x049f8, 0x04970, 0x064b0, 0x168a6, 0x0ea50, 0x06aa0, 0x1a6c4, 0x0aae0,
	0x092e0, 0x0d2e3, 0x0c960, 0x0d557, 0x0d4a0, 0x0da50, 0x05d55, 0x056a0, 0x0a6d0, 0x055d4,
	0x052d0, 0x0a9b8, 0x0a950, 0x0b4a0, 0x0b6a6, 0x0ad50, 0x055a0, 0x0aba4, 0x0a5b0, 0x052b0,
	0x0b273, 0x06930, 0x07337, 0x06aa0, 0x0ad50, 0x14b55, 0x04b60, 0x0a570, 0x054e4, 0x0d160,
	0x0e968, 0x0d520, 0x0daa0, 0x16aa6, 0x056d0, 0x04ae0, 0x0a9d4, 0x0a2d0, 0x0d150, 0x0f252,
];
/** 正月初一 of lunar year 2000. */
const LUNAR_EPOCH = "2000-02-05";
const MONTHS = ["正", "二", "三", "四", "五", "六", "七", "八", "九", "十", "冬", "腊"];
const DIGITS = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

/** Month lengths of one lunar year in order, the leap month (if any) right after its regular month. */
function lunarMonths(info: number): { month: number; leap: boolean; days: number }[] {
	const months = [];
	const leap = info & 0xf;
	for (let m = 1; m <= 12; m++) {
		months.push({ month: m, leap: false, days: info & (0x10000 >> m) ? 30 : 29 });
		if (m === leap) months.push({ month: m, leap: true, days: info & 0x10000 ? 30 : 29 });
	}
	return months;
}

export interface LunarDate {
	month: number;
	day: number;
	leap: boolean;
	/** "十月", "闰四月" */
	monthName: string;
	/** "初一", "廿三" */
	dayName: string;
}

/** Lunar date of a local day between 2000-02-05 and the end of lunar 2099; undefined outside that range. */
export function toLunar(key: string): LunarDate | undefined {
	let offset = daysBetween(LUNAR_EPOCH, key);
	if (offset < 0) return undefined;
	for (const info of LUNAR_INFO)
		for (const m of lunarMonths(info)) {
			if (offset < m.days) {
				const day = offset + 1;
				const dayName = day === 10 ? "初十" : day === 20 ? "二十" : day === 30 ? "三十" : `${["初", "十", "廿"][Math.floor(day / 10)]}${DIGITS[day % 10]}`;
				return { month: m.month, day, leap: m.leap, monthName: `${m.leap ? "闰" : ""}${MONTHS[m.month - 1]}月`, dayName };
			}
			offset -= m.days;
		}
	return undefined;
}

const SOLAR_FESTIVALS: Record<string, string> = {
	"01-01": "元旦",
	"02-14": "情人节",
	"03-08": "妇女节",
	"05-01": "劳动节",
	"06-01": "儿童节",
	"10-01": "国庆节",
	"12-25": "圣诞节",
};
const LUNAR_FESTIVALS: Record<string, string> = {
	"1-1": "春节",
	"1-15": "元宵节",
	"5-5": "端午节",
	"7-7": "七夕",
	"8-15": "中秋节",
	"9-9": "重阳节",
	"12-8": "腊八",
};

/** Short label under a calendar day: festival, else 初一 → month name, else the lunar day. */
export function dayLabel(key: string): { text: string; festival: boolean } {
	const lunar = toLunar(key);
	const festival =
		(lunar && !lunar.leap && (LUNAR_FESTIVALS[`${lunar.month}-${lunar.day}`] ?? (lunar.month === 12 && toLunar(addDays(key, 1))?.day === 1 ? "除夕" : undefined))) ??
		SOLAR_FESTIVALS[key.slice(5)];
	if (festival) return { text: festival, festival: true };
	if (!lunar) return { text: "", festival: false };
	return { text: lunar.day === 1 ? lunar.monthName : lunar.dayName, festival: false };
}

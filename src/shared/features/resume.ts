// 工作现场: sites the user is likely to open next, read from browsing behaviour alone (no model). Every visit in the
// last 7 days counts by how the page was reached (typed / bookmark > link > reload) and fades with age; a site's
// score adds up its pages and grows when it is a habit across days or at this time of day. Sites already open in a
// tab, search results, search engine home pages and sign-in flows are left out.
import { listTabs } from "../browser";

export interface ResumeSite {
	/** Hostname without "www.": one row per site. */
	host: string;
	/** The page to open: the site's highest-scoring page. */
	url: string;
	title: string;
	/** The site's pages, best first (includes `url`). */
	pages: { url: string; title: string }[];
	lastVisit: number;
	/** Visits since midnight. */
	today: number;
	/** Distinct days with a visit in the window. */
	days: number;
	/** Distinct earlier days with a visit within HABIT_MINUTES of the current time of day. */
	habitDays: number;
	score: number;
}

export const RESUME_WINDOW_DAYS = 7;
/** A visit counts half as much after this many hours. */
const HALF_LIFE_H = 24;
/** History entries examined (most recent first); each costs one getVisits call. */
const MAX_URLS = 240;
const MAX_SITES = 8;
const MIN_SCORE = 0.5;
/** "At this time of day": a visit on an earlier day within this many minutes of now. */
const HABIT_MINUTES = 90;

/** How much a visit says about intent, by how the page was reached. Subframe navigations count for nothing. */
const TRANSITION_WEIGHT: Record<string, number> = {
	typed: 1.6,
	auto_bookmark: 1.6,
	keyword: 1.2,
	generated: 1,
	link: 1,
	form_submit: 0.6,
	auto_toplevel: 0.5,
	keyword_generated: 0.4,
	// also session restore and reopening a closed tab
	reload: 0.25,
};
/** Reached on purpose: one such visit is enough for a site to qualify. */
const INTENT = new Set(["typed", "auto_bookmark", "keyword"]);

const SEARCH_HOST = /^(www\.|cn\.|m\.)?(google|bing|baidu|sogou|so|duckduckgo|yandex)\.[a-z.]+$/i;
const SEARCH_PATH = /^\/(search|s|web|results)\/?$/i;
const SEARCH_PARAMS = ["q", "wd", "word", "query", "keyword", "search_query"];
const AUTH_HOST = /^(accounts?|login|passport|sso|auth|signin|signup)\./i;
const AUTH_PATH = /\/(login|signin|sign-in|signup|sign-up|logout|oauth2?|authorize|callback|sso)(\/|\.|$)/i;

/** Pages passed through on the way somewhere: search results, search engine home pages, sign-in flows. */
function isNoise(u: URL): boolean {
	if (u.hostname.startsWith("search.")) return true;
	if (SEARCH_PATH.test(u.pathname) && SEARCH_PARAMS.some((p) => u.searchParams.has(p))) return true;
	if (SEARCH_HOST.test(u.hostname) && (u.pathname === "/" || SEARCH_PATH.test(u.pathname))) return true;
	return AUTH_HOST.test(u.hostname) || AUTH_PATH.test(u.pathname);
}

function parse(url: string | undefined): URL | undefined {
	if (!url || !/^https?:/.test(url)) return undefined;
	try {
		return new URL(url);
	} catch {
		return undefined;
	}
}

const siteOf = (u: URL) => u.hostname.replace(/^www\./, "");

/** One key per page: no fragment, no utm_* / spm tracking parameters. */
function pageKey(u: URL): string {
	const k = new URL(u.href);
	k.hash = "";
	for (const p of [...k.searchParams.keys()]) if (p.startsWith("utm_") || p === "spm") k.searchParams.delete(p);
	return k.href;
}

const minuteOfDay = (t: number) => {
	const d = new Date(t);
	return d.getHours() * 60 + d.getMinutes();
};

const dayKey = (t: number) => new Date(t).toDateString();

interface SiteAcc {
	host: string;
	pages: Map<string, { url: string; title: string; score: number }>;
	score: number;
	count: number;
	intent: boolean;
	lastVisit: number;
	today: number;
	days: Set<string>;
	habitDays: Set<string>;
}

/** Ranked sites to open next. Needs the optional "history" permission. */
export async function suggestResume(): Promise<ResumeSite[]> {
	const now = Date.now();
	const start = now - RESUME_WINDOW_DAYS * 86400_000;
	const todayKey = dayKey(now);
	const nowMinute = minuteOfDay(now);
	const [items, tabs] = await Promise.all([chrome.history.search({ text: "", startTime: start, maxResults: MAX_URLS * 2 }), listTabs()]);
	const open = new Set(
		tabs.flatMap((t) => {
			const u = parse(t.url);
			return u ? [siteOf(u)] : [];
		}),
	);
	const candidates = items
		.flatMap((item) => {
			const u = parse(item.url);
			return u && !isNoise(u) && !open.has(siteOf(u)) ? [{ item, u }] : [];
		})
		.slice(0, MAX_URLS);
	const visits = await Promise.all(candidates.map(({ item }) => chrome.history.getVisits({ url: item.url! })));

	const sites = new Map<string, SiteAcc>();
	candidates.forEach(({ item, u }, i) => {
		const host = siteOf(u);
		const site = sites.get(host) ?? { host, pages: new Map(), score: 0, count: 0, intent: false, lastVisit: 0, today: 0, days: new Set(), habitDays: new Set() };
		let pageScore = 0;
		for (const v of visits[i]) {
			const t = v.visitTime ?? 0;
			const weight = TRANSITION_WEIGHT[v.transition] ?? 0;
			// Visits synced from other devices are not behaviour in this browser.
			if (t < start || weight === 0 || v.isLocal === false) continue;
			pageScore += weight * 2 ** (-(now - t) / 3600_000 / HALF_LIFE_H);
			site.count++;
			site.intent ||= INTENT.has(v.transition);
			site.lastVisit = Math.max(site.lastVisit, t);
			const day = dayKey(t);
			site.days.add(day);
			if (day === todayKey) site.today++;
			else {
				const gap = Math.abs(minuteOfDay(t) - nowMinute);
				if (Math.min(gap, 1440 - gap) <= HABIT_MINUTES) site.habitDays.add(day);
			}
		}
		if (pageScore === 0) return;
		site.score += pageScore;
		const key = pageKey(u);
		const page = site.pages.get(key);
		if (page) page.score += pageScore;
		else site.pages.set(key, { url: item.url!, title: item.title ?? "", score: pageScore });
		sites.set(host, site);
	});

	return [...sites.values()]
		.filter((s) => s.count >= 2 || s.intent)
		.map((s): ResumeSite => {
			const pages = [...s.pages.values()].sort((a, b) => b.score - a.score).map(({ url, title }) => ({ url, title }));
			return {
				host: s.host,
				url: pages[0].url,
				title: pages[0].title,
				pages,
				lastVisit: s.lastVisit,
				today: s.today,
				days: s.days.size,
				habitDays: s.habitDays.size,
				score: s.score * (1 + 0.15 * (s.days.size - 1)) * (1 + 0.3 * s.habitDays.size),
			};
		})
		.filter((s) => s.score >= MIN_SCORE)
		.sort((a, b) => b.score - a.score)
		.slice(0, MAX_SITES);
}

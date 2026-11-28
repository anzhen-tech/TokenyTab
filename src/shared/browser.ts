import type { SavedTab } from "./types";

export interface TabInfo {
	id: number;
	windowId: number;
	title: string;
	url: string;
	active: boolean;
	groupId: number;
	favIconUrl?: string;
	lastAccessed?: number;
}

const isWebUrl = (url: string | undefined): url is string => !!url && /^(https?|file):/.test(url);

export async function listTabs(options: { currentWindow?: boolean } = {}): Promise<TabInfo[]> {
	const tabs = await chrome.tabs.query(options.currentWindow ? { currentWindow: true } : {});
	return tabs
		.filter((t) => t.id !== undefined && isWebUrl(t.url))
		.map((t) => ({
			id: t.id!,
			windowId: t.windowId,
			title: t.title ?? "",
			url: t.url!,
			active: t.active,
			groupId: t.groupId,
			favIconUrl: t.favIconUrl,
			lastAccessed: t.lastAccessed,
		}));
}

export async function getActiveWebTab(): Promise<TabInfo | undefined> {
	const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
	if (!tab?.id || !isWebUrl(tab.url)) return undefined;
	return { id: tab.id, windowId: tab.windowId, title: tab.title ?? "", url: tab.url, active: true, groupId: tab.groupId };
}

export const toSavedTab = (t: { url: string; title: string; favIconUrl?: string }): SavedTab => ({
	url: t.url,
	title: t.title,
	favIconUrl: t.favIconUrl,
});

/** Runs inside the target page: readable main text without scripts, nav and boilerplate. */
function extractReadableText(maxChars: number): { title: string; url: string; text: string; selection: string } {
	const root = (document.querySelector("article, main, [role=main]") ?? document.body)?.cloneNode(true) as HTMLElement | null;
	if (root) {
		for (const el of root.querySelectorAll("script, style, noscript, svg, nav, footer, header, aside, form, iframe")) el.remove();
	}
	const text = (root?.innerText ?? root?.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
	return {
		title: document.title,
		url: location.href,
		text: text.slice(0, maxChars),
		selection: String(getSelection() ?? "").slice(0, maxChars),
	};
}

export interface PageContent {
	tabId: number;
	title: string;
	url: string;
	text: string;
	selection: string;
}

export async function readTab(tabId: number, maxChars = 12000): Promise<PageContent> {
	const [result] = await chrome.scripting.executeScript({ target: { tabId }, func: extractReadableText, args: [maxChars] });
	if (!result?.result) throw new Error(`无法读取标签页 ${tabId}（可能是浏览器内置页面或未加载完成）`);
	return { tabId, ...result.result };
}

export async function openUrls(urls: string[], options: { newWindow?: boolean } = {}): Promise<void> {
	if (urls.length === 0) return;
	if (options.newWindow) {
		await chrome.windows.create({ url: urls });
		return;
	}
	for (const url of urls) await chrome.tabs.create({ url, active: false });
}

export const GROUP_COLORS = ["blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange", "grey"] as const;
export type GroupColor = (typeof GROUP_COLORS)[number];

export async function groupTabs(groups: { name: string; tabIds: number[]; color?: string }[]): Promise<number> {
	const live = new Map((await listTabs()).map((t) => [t.id, t]));
	let grouped = 0;
	for (const [i, g] of groups.entries()) {
		const ids = g.tabIds.filter((id) => live.has(id));
		if (ids.length === 0) continue;
		// Tab groups cannot span windows: group per window.
		const byWindow = Map.groupBy(ids, (id) => live.get(id)!.windowId);
		for (const [windowId, windowIds] of byWindow) {
			const groupId = await chrome.tabs.group({ tabIds: windowIds as [number, ...number[]], createProperties: { windowId } });
			const color = (GROUP_COLORS as readonly string[]).includes(g.color ?? "") ? (g.color as GroupColor) : GROUP_COLORS[i % GROUP_COLORS.length];
			await chrome.tabGroups.update(groupId, { title: g.name, color });
			grouped += windowIds.length;
		}
	}
	return grouped;
}

export async function closeTabs(tabIds: number[]): Promise<void> {
	if (tabIds.length) await chrome.tabs.remove(tabIds);
}

/** Same page opened more than once (ignoring #hash); the most recently used copy is kept. */
export function findDuplicateTabs(tabs: TabInfo[]): { keep: TabInfo; extra: TabInfo[] }[] {
	const byUrl = new Map<string, TabInfo[]>();
	for (const t of tabs) {
		const key = t.url.replace(/#.*$/, "");
		const list = byUrl.get(key) ?? [];
		list.push(t);
		byUrl.set(key, list);
	}
	return [...byUrl.values()]
		.filter((list) => list.length > 1)
		.map((list) => {
			const sorted = list.toSorted((a, b) => Number(b.active) - Number(a.active) || (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
			return { keep: sorted[0], extra: sorted.slice(1) };
		});
}

/** Free the memory of background tabs untouched for `idleMinutes` (they reload when clicked). */
export async function discardIdleTabs(idleMinutes = 30): Promise<number> {
	const cutoff = Date.now() - idleMinutes * 60_000;
	const tabs = await chrome.tabs.query({ active: false, discarded: false, audible: false });
	let count = 0;
	for (const t of tabs) {
		if (t.id === undefined || t.pinned || (t.lastAccessed ?? Date.now()) > cutoff) continue;
		try {
			await chrome.tabs.discard(t.id);
			count++;
		} catch {
			/* tabs that cannot be discarded (e.g. with unsaved forms) stay loaded */
		}
	}
	return count;
}

export type OptionalPermission = "history" | "bookmarks";

export async function hasPermission(permission: OptionalPermission): Promise<boolean> {
	return chrome.permissions.contains({ permissions: [permission] });
}

/** Must be called from a user gesture (click handler). */
export async function requestPermission(permission: OptionalPermission): Promise<boolean> {
	return chrome.permissions.request({ permissions: [permission] });
}

async function requirePermission(permission: OptionalPermission): Promise<void> {
	if (!(await hasPermission(permission))) {
		const label = permission === "history" ? "浏览历史" : "书签";
		throw new Error(`未授权访问${label}：请在 TokenyTab 设置 →「隐私与权限」中开启。`);
	}
}

export interface HistoryHit {
	url: string;
	title: string;
	lastVisitTime: number;
	visitCount: number;
}

export async function searchHistory(text: string, options: { days?: number; maxResults?: number } = {}): Promise<HistoryHit[]> {
	await requirePermission("history");
	const days = options.days ?? 7;
	const items = await chrome.history.search({
		text,
		startTime: Date.now() - days * 86400_000,
		maxResults: options.maxResults ?? 100,
	});
	return items
		.filter((i) => isWebUrl(i.url))
		.map((i) => ({ url: i.url!, title: i.title ?? "", lastVisitTime: i.lastVisitTime ?? 0, visitCount: i.visitCount ?? 0 }));
}

export async function searchBookmarks(query: string, maxResults = 30): Promise<{ title: string; url: string }[]> {
	await requirePermission("bookmarks");
	const nodes = await chrome.bookmarks.search(query);
	return nodes
		.filter((n) => n.url)
		.slice(0, maxResults)
		.map((n) => ({ title: n.title, url: n.url! }));
}

/**
 * Parse fetched HTML for reading. Chrome checks inline `on*=` handlers of a DOMParser document against
 * the extension page's CSP and logs a violation for each (nothing runs, but a big page floods the
 * console), so they are renamed before parsing.
 */
export function parseHtml(html: string): Document {
	// Each start tag (quote-aware, so `>` inside attribute values does not end it), then its on* attributes.
	const neutral = html.replace(/<[a-z][^>"']*(?:(?:"[^"]*"|'[^']*')[^>"']*)*>/gi, (tag) => tag.replace(/(\s)on([a-z]+\s*=)/gi, "$1data-on$2"));
	return new DOMParser().parseFromString(neutral, "text/html");
}

/** Fetch a URL from an extension page (host permissions bypass CORS) and return readable text. */
export async function fetchReadable(url: string, maxChars = 12000, signal?: AbortSignal): Promise<{ title: string; text: string }> {
	const res = await fetch(url, { signal });
	if (!res.ok) throw new Error(`请求失败 ${res.status}: ${url}`);
	const type = res.headers.get("content-type") ?? "";
	const body = await res.text();
	if (!type.includes("html")) return { title: url, text: body.slice(0, maxChars) };
	const doc = parseHtml(body);
	for (const el of doc.querySelectorAll("script, style, noscript, svg, nav, footer, header, aside, form, iframe")) el.remove();
	const root = doc.querySelector("article, main, [role=main]") ?? doc.body;
	const text = (root?.textContent ?? "").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();
	return { title: doc.title || url, text: text.slice(0, maxChars) };
}

export const hostOf = (url: string): string => {
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch {
		return "";
	}
};

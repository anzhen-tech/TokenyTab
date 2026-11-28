// Default search engine for the composer's 搜索 mode, Shift+Enter and the 「用 … 搜索」 menu entry.
import type { Settings } from "./settings";

/** `url` is a template: %s is replaced by the encoded query. */
export const SEARCH_ENGINES = [
	{ id: "google", name: "Google", url: "https://www.google.com/search?q=%s" },
	{ id: "bing", name: "必应", url: "https://www.bing.com/search?q=%s" },
	{ id: "baidu", name: "百度", url: "https://www.baidu.com/s?wd=%s" },
	{ id: "sogou", name: "搜狗", url: "https://www.sogou.com/web?query=%s" },
	{ id: "duckduckgo", name: "DuckDuckGo", url: "https://duckduckgo.com/?q=%s" },
	{ id: "perplexity", name: "Perplexity", url: "https://www.perplexity.ai/search?q=%s" },
] as const;

export type SearchEngineId = (typeof SEARCH_ENGINES)[number]["id"] | "custom";

/** A usable custom template: an http(s) URL with a %s placeholder. */
export function isSearchTemplate(template: string): boolean {
	const t = template.trim();
	if (!t.includes("%s")) return false;
	try {
		return /^https?:$/.test(new URL(t.replaceAll("%s", "q")).protocol);
	} catch {
		return false;
	}
}

type SearchPrefs = Pick<Settings, "searchEngine" | "customSearchUrl">;

/** The engine in use. A custom template that is not usable yet falls back to Google. */
export function searchEngine(prefs: SearchPrefs): { name: string; url: string } {
	if (prefs.searchEngine === "custom" && isSearchTemplate(prefs.customSearchUrl)) {
		const url = prefs.customSearchUrl.trim();
		return { name: new URL(url.replaceAll("%s", "q")).hostname.replace(/^www\./, ""), url };
	}
	return SEARCH_ENGINES.find((e) => e.id === prefs.searchEngine) ?? SEARCH_ENGINES[0];
}

export const searchUrl = (query: string, prefs: SearchPrefs): string => searchEngine(prefs).url.replaceAll("%s", encodeURIComponent(query.trim()));

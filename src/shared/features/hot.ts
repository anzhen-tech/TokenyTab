// 热榜: public, login-free JSON lists (extension pages fetch them directly via the <all_urls> host permission).
// Weibo's hot-search API needs a login cookie, so 抖音 takes its place.
import { kvGet, kvSet } from "../db";

export type HotSource = "bilibili" | "zhihu" | "baidu" | "douyin" | "hn";

export interface HotItem {
	title: string;
	url: string;
	/** Display heat, e.g. "1096万" or "678 分". */
	heat?: string;
	note?: string;
}

export interface HotList {
	source: HotSource;
	at: number;
	items: HotItem[];
}

export const HOT_SOURCES: { id: HotSource; label: string; name: string; home: string }[] = [
	{ id: "bilibili", label: "B站", name: "B站热门", home: "https://www.bilibili.com/v/popular/all" },
	{ id: "zhihu", label: "知乎", name: "知乎热榜", home: "https://www.zhihu.com/hot" },
	{ id: "baidu", label: "百度", name: "百度热搜", home: "https://top.baidu.com/board?tab=realtime" },
	{ id: "douyin", label: "抖音", name: "抖音热榜", home: "https://www.douyin.com/hot" },
	{ id: "hn", label: "HN", name: "Hacker News", home: "https://news.ycombinator.com/" },
];

const TTL = 15 * 60_000;
const LIMIT = 30;

/** 7808315 → "781万"; 123456789 → "1.2亿". */
export function compactNumber(n: number): string {
	if (n >= 1e8) return `${(n / 1e8).toFixed(1).replace(/\.0$/, "")}亿`;
	if (n >= 1e4) return `${n >= 1e6 ? Math.round(n / 1e4) : (n / 1e4).toFixed(1).replace(/\.0$/, "")}万`;
	return String(n);
}

async function json<T>(url: string, signal?: AbortSignal): Promise<T> {
	const res = await fetch(url, { signal });
	if (!res.ok) throw new Error(`请求失败 ${res.status}`);
	return res.json() as Promise<T>;
}

const LOADERS: Record<HotSource, (signal?: AbortSignal) => Promise<HotItem[]>> = {
	async bilibili(signal) {
		const d = await json<{ code: number; message: string; data?: { list: { title: string; bvid: string; owner?: { name: string }; stat: { view: number } }[] } }>(
			`https://api.bilibili.com/x/web-interface/popular?ps=${LIMIT}`,
			signal,
		);
		if (d.code !== 0 || !d.data) throw new Error(`B站返回：${d.message}`);
		return d.data.list.map((v) => ({ title: v.title, url: `https://www.bilibili.com/video/${v.bvid}`, heat: `${compactNumber(v.stat.view)}播放`, note: v.owner?.name }));
	},
	async zhihu(signal) {
		const d = await json<{ data: { detail_text?: string; target: { title: string; url: string; excerpt?: string } }[] }>(
			`https://api.zhihu.com/topstory/hot-list?limit=${LIMIT}`,
			signal,
		);
		return d.data.map((x) => {
			// target.id exceeds Number precision; the question id is read from the URL string instead.
			const id = x.target.url.match(/questions\/(\d+)/)?.[1];
			return {
				title: x.target.title,
				url: id ? `https://www.zhihu.com/question/${id}` : "https://www.zhihu.com/hot",
				heat: x.detail_text?.replace(/\s*万热度$/, "万").replace(/\s*热度$/, ""),
				note: x.target.excerpt,
			};
		});
	},
	async baidu(signal) {
		const d = await json<{ success: boolean; data?: { cards: { content: { query: string; url?: string; rawUrl?: string; hotScore?: string; desc?: string }[] }[] } }>(
			"https://top.baidu.com/api/board?platform=pc&tab=realtime",
			signal,
		);
		const list = d.data?.cards[0]?.content;
		if (!d.success || !list) throw new Error("百度热搜返回格式变化");
		return list.slice(0, LIMIT).map((x) => ({
			title: x.query,
			url: x.rawUrl || x.url || `https://www.baidu.com/s?wd=${encodeURIComponent(x.query)}`,
			heat: x.hotScore ? compactNumber(Number(x.hotScore)) : undefined,
			note: x.desc,
		}));
	},
	async douyin(signal) {
		const d = await json<{ status_code: number; word_list?: { word: string; hot_value: number }[] }>("https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/", signal);
		if (d.status_code !== 0 || !d.word_list) throw new Error("抖音热榜返回格式变化");
		return d.word_list.slice(0, LIMIT).map((x) => ({ title: x.word, url: `https://www.douyin.com/search/${encodeURIComponent(x.word)}`, heat: compactNumber(x.hot_value) }));
	},
	async hn(signal) {
		const d = await json<{ hits: { objectID: string; title: string; url?: string; points: number; num_comments: number }[] }>(
			`https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=${LIMIT}`,
			signal,
		);
		return d.hits
			.sort((a, b) => b.points - a.points)
			.map((x) => ({
				title: x.title,
				url: x.url || `https://news.ycombinator.com/item?id=${x.objectID}`,
				heat: `${x.points} 分`,
				note: `${x.num_comments} 评论`,
			}));
	},
};

/** One source's list, cached in kv for 15 minutes. */
export async function getHotList(source: HotSource, options: { force?: boolean; signal?: AbortSignal } = {}): Promise<HotList> {
	const key = `hot:${source}`;
	if (!options.force) {
		const cached = await kvGet<HotList>(key);
		if (cached && Date.now() - cached.at < TTL) return cached;
	}
	const list: HotList = { source, at: Date.now(), items: await LOADERS[source](options.signal) };
	await kvSet(key, list);
	return list;
}

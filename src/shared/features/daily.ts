// 每日一图 (Bing) and 今日诗词 / 一言: small daily content cached in kv.
import { kvGet, kvSet } from "../db";
import { today } from "../settings";

export interface DailyImage {
	/** YYYY-MM-DD the image was featured. */
	date: string;
	title: string;
	copyright: string;
	/** 1920×1080 for display. */
	url: string;
	/** Original UHD file. */
	full: string;
	link?: string;
}

/** Bing's last 8 daily images, newest first; fetched once per day. */
export async function getDailyImages(signal?: AbortSignal): Promise<DailyImage[]> {
	const key = `bing:${today()}`;
	const cached = await kvGet<DailyImage[]>(key);
	if (cached?.length) return cached;
	const res = await fetch("https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=zh-CN", { signal });
	if (!res.ok) throw new Error(`必应返回 ${res.status}`);
	const d = (await res.json()) as { images: { startdate: string; title: string; copyright: string; urlbase: string; copyrightlink?: string }[] };
	const images = d.images.map((i) => ({
		date: `${i.startdate.slice(0, 4)}-${i.startdate.slice(4, 6)}-${i.startdate.slice(6, 8)}`,
		title: i.title,
		copyright: i.copyright,
		url: `https://www.bing.com${i.urlbase}_1920x1080.jpg`,
		full: `https://www.bing.com${i.urlbase}_UHD.jpg`,
		link: i.copyrightlink,
	}));
	await kvSet(key, images);
	return images;
}

export type PoemMode = "poem" | "hitokoto";

export interface Poem {
	mode: PoemMode;
	text: string;
	/** "杨万里《晓出净慈寺送林子方》" / "《三体》" */
	source?: string;
	day: string;
}

async function fetchPoem(signal?: AbortSignal): Promise<Omit<Poem, "day" | "mode">> {
	const res = await fetch("https://v1.jinrishici.com/all.json", { signal });
	if (!res.ok) throw new Error(`今日诗词返回 ${res.status}`);
	const d = (await res.json()) as { content: string; origin?: string; author?: string };
	return { text: d.content, source: `${d.author ?? ""}${d.origin ? `《${d.origin}》` : ""}` || undefined };
}

async function fetchHitokoto(signal?: AbortSignal): Promise<Omit<Poem, "day" | "mode">> {
	// d 文学 · i 诗词 · k 哲学 · h 影视
	const res = await fetch("https://v1.hitokoto.cn/?c=d&c=i&c=k&c=h", { signal });
	if (!res.ok) throw new Error(`一言返回 ${res.status}`);
	const d = (await res.json()) as { hitokoto: string; from?: string; from_who?: string | null };
	return { text: d.hitokoto, source: `${d.from_who ?? ""}${d.from ? `《${d.from}》` : ""}` || undefined };
}

/** Today's line for `mode`; a new one each day or on `force`. 今日诗词 falls back to 一言 when unreachable. */
export async function getPoem(mode: PoemMode, options: { force?: boolean; signal?: AbortSignal } = {}): Promise<Poem> {
	const key = `poem:${mode}`;
	const day = today();
	if (!options.force) {
		const cached = await kvGet<Poem>(key);
		if (cached?.day === day) return cached;
	}
	let line: Omit<Poem, "day" | "mode">;
	if (mode === "hitokoto") line = await fetchHitokoto(options.signal);
	else
		try {
			line = await fetchPoem(options.signal);
		} catch (err) {
			if (options.signal?.aborted) throw err;
			line = await fetchHitokoto(options.signal);
		}
	const poem: Poem = { ...line, mode, day };
	await kvSet(key, poem);
	return poem;
}

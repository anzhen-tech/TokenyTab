// 喜加一: Epic Games Store free games (current and upcoming), shared by the games card and the epic-free site tool.
import { kvGet, kvSet } from "../db";

export interface FreeGame {
	title: string;
	url: string;
	image?: string;
	description: string;
	/** "now": free until `end`; "upcoming": free from `start`. */
	status: "now" | "upcoming";
	start: string;
	end: string;
	/** Regular price, e.g. "¥60.00". */
	price?: string;
}

interface Offer {
	startDate: string;
	endDate: string;
	discountSetting?: { discountPercentage: number };
}

interface EpicElement {
	title: string;
	description?: string;
	productSlug?: string | null;
	keyImages?: { type: string; url: string }[];
	catalogNs?: { mappings?: { pageSlug: string }[] | null };
	offerMappings?: { pageSlug: string }[] | null;
	price?: { totalPrice?: { fmtPrice?: { originalPrice?: string } } };
	promotions?: { promotionalOffers?: { promotionalOffers: Offer[] }[]; upcomingPromotionalOffers?: { promotionalOffers: Offer[] }[] } | null;
}

export const EPIC_FREE_PAGE = "https://store.epicgames.com/zh-CN/free-games";
const TTL = 60 * 60_000;

const freeOffer = (groups: { promotionalOffers: Offer[] }[] | undefined): Offer | undefined =>
	groups?.flatMap((g) => g.promotionalOffers).find((o) => o.discountSetting?.discountPercentage === 0);

/** This week's and upcoming free games, current ones first. */
export async function fetchEpicFreeGames(signal?: AbortSignal): Promise<FreeGame[]> {
	const res = await fetch("https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=zh-CN&country=CN&allowCountries=CN", { signal });
	if (!res.ok) throw new Error(`Epic 返回 ${res.status}`);
	const data = (await res.json()) as { data?: { Catalog?: { searchStore?: { elements?: EpicElement[] } } } };
	const games: FreeGame[] = [];
	for (const el of data.data?.Catalog?.searchStore?.elements ?? []) {
		const now = freeOffer(el.promotions?.promotionalOffers);
		const next = freeOffer(el.promotions?.upcomingPromotionalOffers);
		const offer = now ?? next;
		if (!offer) continue;
		const slug = el.catalogNs?.mappings?.[0]?.pageSlug ?? el.offerMappings?.[0]?.pageSlug ?? el.productSlug?.replace(/\/home$/, "");
		const images = el.keyImages ?? [];
		const image = (images.find((i) => i.type === "OfferImageWide") ?? images.find((i) => i.type === "DieselStoreFrontWide") ?? images.find((i) => i.type === "Thumbnail"))?.url;
		games.push({
			title: el.title,
			url: slug ? `https://store.epicgames.com/zh-CN/p/${slug}` : EPIC_FREE_PAGE,
			image,
			description: (el.description ?? "").slice(0, 160),
			status: now ? "now" : "upcoming",
			start: offer.startDate,
			end: offer.endDate,
			price: el.price?.totalPrice?.fmtPrice?.originalPrice,
		});
	}
	return games.sort((a, b) => Number(a.status === "upcoming") - Number(b.status === "upcoming") || a.start.localeCompare(b.start));
}

/** fetchEpicFreeGames cached for an hour (the card refreshes on every new tab). */
export async function getEpicFreeGames(options: { force?: boolean; signal?: AbortSignal } = {}): Promise<{ at: number; games: FreeGame[] }> {
	if (!options.force) {
		const cached = await kvGet<{ at: number; games: FreeGame[] }>("epic-free");
		if (cached && Date.now() - cached.at < TTL) return cached;
	}
	const value = { at: Date.now(), games: await fetchEpicFreeGames(options.signal) };
	await kvSet("epic-free", value);
	return value;
}

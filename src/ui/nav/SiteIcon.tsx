import { type CSSProperties, type ReactNode, type SyntheticEvent, useEffect, useMemo, useState } from "react";
import { faviconUrl, hostname } from "../../shared/nav";

const FAVICON_SIZE = 64;
const SIG_SIZE = 16;

/** Remember winning icon URL per host during this session so modals and grid tiles render immediately. */
const resolvedIconCache = new Map<string, string>();
const failedHosts = new Set<string>();

export function signature(img: HTMLImageElement): string {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = SIG_SIZE;
	const ctx = canvas.getContext("2d");
	if (!ctx) return "";
	ctx.drawImage(img, 0, 0, SIG_SIZE, SIG_SIZE);
	return canvas.toDataURL();
}

let defaultSignature: Promise<string> | undefined;

/** Chrome's favicon cache answers unknown pages with a generic globe; fingerprint it once to detect "no favicon". */
export function genericFaviconSignature(): Promise<string> {
	if (defaultSignature) return defaultSignature;
	const { promise, resolve } = Promise.withResolvers<string>();
	const img = new Image();
	img.onload = () => resolve(signature(img));
	img.onerror = () => resolve("");
	img.src = faviconUrl("https://no-favicon.invalid/", FAVICON_SIZE);
	defaultSignature = promise;
	return promise;
}

/**
 * Ordered favicon sources:
 * 0. Chrome local cache (/_favicon/): instant for visited sites.
 * 1. Site's own /favicon.ico: fast and directly reachable in mainland China.
 * 2. favicon.im CDN: resolves <link rel="icon"> for SPAs / CDN-hosted icons (returns 404 when missing).
 * 3. Google S2 favicon service: final fallback when global network is available.
 */
function iconCandidates(pageUrl: string): string[] {
	const list: string[] = [faviconUrl(pageUrl, FAVICON_SIZE)];
	let origin = "";
	try {
		const u = new URL(pageUrl);
		if (/^https?:$/i.test(u.protocol)) origin = u.origin;
	} catch {
		/* ignore */
	}
	const host = hostname(pageUrl);
	if (origin) list.push(`${origin}/favicon.ico`);
	if (host && host.includes(".")) {
		list.push(`https://favicon.im/${encodeURIComponent(host)}?larger=true`);
		list.push(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`);
	}
	return list;
}

/**
 * `.site-icon`: tries Chrome's local favicon cache, then the site's own /favicon.ico and public favicon CDNs;
 * shows the coloured letter tile while loading or if all sources fail. `--c` carries the tile colour for "soft" style.
 */
export function SiteIcon({ url, color, letter, children }: { url: string; color: string; letter: string; children?: ReactNode }) {
	const host = hostname(url);
	const candidates = useMemo(() => iconCandidates(url), [url]);
	const cached = resolvedIconCache.get(host);

	const [tier, setTier] = useState(() => (cached ? -1 : failedHosts.has(host) ? candidates.length : 0));
	const [ready, setReady] = useState(() => !!cached);

	useEffect(() => {
		const hit = resolvedIconCache.get(host);
		if (hit) {
			setTier(-1);
			setReady(true);
		} else if (failedHosts.has(host)) {
			setTier(candidates.length);
			setReady(false);
		} else {
			setTier(0);
			setReady(false);
		}
	}, [host, candidates.length]);

	const src = tier === -1 ? cached : tier < candidates.length ? candidates[tier] : undefined;

	const advance = () => {
		if (tier === -1) {
			resolvedIconCache.delete(host);
			setReady(false);
			setTier(0);
			return;
		}
		const next = tier + 1;
		setReady(false);
		setTier(next);
		if (next >= candidates.length) failedHosts.add(host);
	};

	const onLoad = (e: SyntheticEvent<HTMLImageElement>) => {
		const img = e.currentTarget;
		const w = img.naturalWidth;
		const h = img.naturalHeight;
		if (!w || !h) return advance();

		// Tier 0 is same-origin Chrome cache: detect and skip Chrome's generic grey globe.
		if (tier === 0) {
			const sig = signature(img);
			void genericFaviconSignature().then((generic) => {
				if (generic && sig === generic) {
					advance();
				} else {
					if (src) resolvedIconCache.set(host, src);
					setReady(true);
				}
			});
			return;
		}

		// Remote tiers: reject 1×1 pixels; for Google S2 (last tier, requested sz=64), reject its 16×16 generic globe.
		const minSize = tier === candidates.length - 1 ? 20 : 16;
		if (w < minSize || h < minSize) return advance();

		if (src) resolvedIconCache.set(host, src);
		setReady(true);
	};

	const style = { "--c": color, background: ready ? undefined : color } as CSSProperties;
	return (
		<span className={`site-icon${ready ? " fav" : ""}`} style={style}>
			{!ready && letter}
			{src && (
				<img
					key={src}
					src={src}
					alt=""
					loading="lazy"
					referrerPolicy="no-referrer"
					draggable={false}
					className={ready ? undefined : "loading"}
					onLoad={onLoad}
					onError={advance}
				/>
			)}
			{children}
		</span>
	);
}

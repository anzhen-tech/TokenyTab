// Small building blocks shared by the card bodies: favicons, list rows, expand toggles, clamped text.
import { ChevronDown } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { faviconUrl } from "../../shared/nav";
import { useShell } from "../shell/context";
import { useCanvas } from "./context";

/** Where a card's links open: on the new tab board they replace the new tab, like the 导航 grid; elsewhere (chat,
 *  side panel) in a new tab. */
export function useLinkTarget(): "_blank" | undefined {
	const canvas = useCanvas();
	const { surface } = useShell();
	return surface === "newtab" && canvas.placement === "board" ? undefined : "_blank";
}

/** 16px favicon from Chrome's favicon cache; a neutral dot when the page has none. */
export function Favicon({ url, src }: { url?: string; src?: string }) {
	const [failed, setFailed] = useState(false);
	const href = src || (url && /^https?:/.test(url) ? faviconUrl(url, 32) : undefined);
	if (!href || failed) return <span className="fav-img" aria-hidden />;
	return <img className="fav-img" src={href} alt="" draggable={false} onError={() => setFailed(true)} />;
}

/** "展开其余 N 条" / "收起" under a truncated list or text block. */
export function MoreToggle({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) {
	return (
		<button type="button" className={`more-toggle${open ? " open" : ""}`} aria-expanded={open} onClick={onToggle}>
			{open ? "收起" : label}
			<ChevronDown className="i s" />
		</button>
	);
}

/** First `limit` items, with a toggle revealing the rest. */
export function useLimit<T>(items: T[], limit: number): { shown: T[]; toggle: ReactNode } {
	const [open, setOpen] = useState(false);
	const rest = items.length - limit;
	return {
		shown: open || rest <= 0 ? items : items.slice(0, limit),
		toggle: rest > 0 && <MoreToggle open={open} onToggle={() => setOpen(!open)} label={`展开其余 ${rest} 条`} />,
	};
}

/** Readable plain-text block (line breaks kept), clamped to a few lines with an expand toggle when it overflows. */
export function ClampText({ text, className = "" }: { text: string; className?: string }) {
	const ref = useRef<HTMLDivElement>(null);
	const [open, setOpen] = useState(false);
	const [overflows, setOverflows] = useState(false);
	useLayoutEffect(() => {
		const el = ref.current;
		if (el && !open) setOverflows(el.scrollHeight > el.clientHeight + 1);
	}, [text, open]);
	return (
		<div className="clamp-block">
			<div ref={ref} className={`clamp-text ${className}${open ? " open" : ""}`}>
				{text}
			</div>
			{(overflows || open) && <MoreToggle open={open} onToggle={() => setOpen(!open)} label="展开全文" />}
		</div>
	);
}

/** The scrolling body of a board tile; undefined in the conversation and in the 放大 view, where nothing is clipped. */
function tileBody(el: Element | null): HTMLElement | undefined {
	const body = el?.closest<HTMLElement>(".w-body");
	return body && !body.closest(".w-zoom") ? body : undefined;
}

/** Height of the tile body a card renders in; Infinity in 放大 and the conversation, where nothing is clipped. */
export function useBodyHeight(): [(el: HTMLElement | null) => void, number] {
	const [el, setEl] = useState<HTMLElement | null>(null);
	const [height, setHeight] = useState(Number.POSITIVE_INFINITY);
	useLayoutEffect(() => {
		if (!el) return;
		const body = tileBody(el);
		if (!body) return setHeight(Number.POSITIVE_INFINITY);
		const check = () => setHeight(body.clientHeight);
		check();
		const observer = new ResizeObserver(check);
		observer.observe(body);
		return () => observer.disconnect();
	}, [el]);
	return [setEl, height];
}

export interface Clipped {
	/** The tile body scrolls. */
	overflow: boolean;
	/** List items cut off below the visible area. */
	hidden: number;
	atEnd: boolean;
	/** Scroll one page down, or back to the top. */
	page: (down: boolean) => void;
}

/** How much of a list is cut off by its tile body, kept current on resize, scroll and every render. */
export function useClipped(): [(el: HTMLElement | null) => void, Clipped] {
	const [list, setList] = useState<HTMLElement | null>(null);
	const [state, setState] = useState({ overflow: false, hidden: 0, atEnd: false });
	const measure = useCallback(() => {
		const body = tileBody(list);
		let next = { overflow: false, hidden: 0, atEnd: false };
		if (list && body && body.scrollHeight > body.clientHeight + 1) {
			const bottom = body.getBoundingClientRect().bottom + 2;
			let hidden = 0;
			for (const row of list.children) if (row.getBoundingClientRect().bottom > bottom) hidden++;
			next = { overflow: true, hidden, atEnd: body.scrollTop + body.clientHeight >= body.scrollHeight - 2 };
		}
		setState((s) => (s.overflow === next.overflow && s.hidden === next.hidden && s.atEnd === next.atEnd ? s : next));
	}, [list]);
	useLayoutEffect(measure);
	useEffect(() => {
		const body = tileBody(list);
		if (!list || !body) return;
		const observer = new ResizeObserver(measure);
		observer.observe(body);
		observer.observe(list);
		body.addEventListener("scroll", measure, { passive: true });
		return () => {
			observer.disconnect();
			body.removeEventListener("scroll", measure);
		};
	}, [list, measure]);
	const page = (down: boolean) => {
		const body = tileBody(list);
		if (body) body.scrollTo({ top: down ? body.scrollTop + body.clientHeight - 36 : 0, behavior: "smooth" });
	};
	return [setList, { ...state, page }];
}

/** One entry of a result list: favicon, one-line title, two-line snippet, meta line. Links open in a new tab. */
export function ResRow({
	url,
	title,
	snippet,
	meta,
	lead,
	mono,
}: {
	url?: string;
	title: ReactNode;
	snippet?: ReactNode;
	meta?: ReactNode;
	/** Replaces the favicon in the leading column. */
	lead?: ReactNode;
	mono?: boolean;
}) {
	const content = (
		<>
			<span className="res-lead">{lead ?? <Favicon url={url} />}</span>
			<span className="res-main">
				<span className={`t ellipsis${mono ? " mono" : ""}`}>{title}</span>
				{snippet && <span className="s clamp2">{snippet}</span>}
				{meta && <span className="meta ellipsis">{meta}</span>}
			</span>
		</>
	);
	return url ? (
		<a className="res res-row" href={url} target="_blank" rel="noreferrer" title={url}>
			{content}
		</a>
	) : (
		<div className="res res-row">{content}</div>
	);
}

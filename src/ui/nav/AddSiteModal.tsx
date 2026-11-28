import { type FormEvent, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { hostname, type NavSite, normalizeUrl, siteColor, siteLetter } from "../../shared/nav";
import { PRESET_CATEGORIES, PRESET_SITES, type PresetSite } from "../../shared/sitePresets";
import { Icon } from "../shell/Icon";
import { SiteIcon } from "./SiteIcon";

export interface SiteModalDraft {
	/** Present when editing an existing site; omitted when adding new sites. */
	id?: string;
	title: string;
	url: string;
}

const ALL = "全部";
const CATS = [ALL, ...PRESET_CATEGORIES] as const;

/** Normalize a URL to a host+path key so already-added presets match regardless of trailing slash / www. */
export function urlKey(url: string): string {
	try {
		const u = new URL(url);
		return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "")}`;
	} catch {
		return url.trim().toLowerCase();
	}
}

/**
 * Modal for adding or editing navigation sites. Adding opens a custom URL bar plus a searchable,
 * categorized library of popular presets where users can one-click toggle multiple sites into the group.
 */
export function AddSiteModal({
	groupName,
	existing,
	draft,
	onClose,
	onSaveCustom,
	onTogglePreset,
}: {
	groupName: string;
	existing: NavSite[];
	draft: SiteModalDraft;
	onClose: () => void;
	onSaveCustom: (data: { id?: string; title: string; url: string }) => boolean;
	onTogglePreset: (site: { title: string; url: string }) => void;
}) {
	const editing = !!draft.id;
	const [title, setTitle] = useState(draft.title);
	const [url, setUrl] = useState(draft.url);
	const [query, setQuery] = useState("");
	const [cat, setCat] = useState<string>(ALL);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			e.preventDefault();
			e.stopPropagation();
			onClose();
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [onClose]);

	const existingKeys = useMemo(() => new Set(existing.map((s) => urlKey(s.url))), [existing]);

	const q = query.trim().toLowerCase();
	const filtered = useMemo(
		() =>
			PRESET_SITES.filter((p) => {
				if (cat !== ALL && p.category !== cat) return false;
				if (!q) return true;
				return `${p.title} ${p.desc} ${p.category} ${hostname(p.url)} ${p.keywords ?? ""}`.toLowerCase().includes(q);
			}),
		[cat, q],
	);

	const counts = useMemo(() => {
		const map = new Map<string, number>([[ALL, PRESET_SITES.length]]);
		for (const c of PRESET_CATEGORIES) map.set(c, 0);
		for (const p of PRESET_SITES) map.set(p.category, (map.get(p.category) ?? 0) + 1);
		return map;
	}, []);

	const submitCustom = (e: FormEvent) => {
		e.preventDefault();
		const normalized = normalizeUrl(url);
		if (!normalized) {
			onSaveCustom({ id: draft.id, title, url });
			return;
		}
		const ok = onSaveCustom({ id: draft.id, title: title.trim() || hostname(normalized), url: normalized });
		if (!ok) return;
		if (editing) onClose();
		else {
			setTitle("");
			setUrl("");
		}
	};

	const renderPreset = (p: PresetSite) => {
		const added = existingKeys.has(urlKey(p.url));
		return (
			<button
				key={p.url}
				type="button"
				className={`preset-card${added ? " on" : ""}`}
				aria-pressed={added}
				title={`${p.title} · ${hostname(p.url)}\n${added ? "点击从当前分组移除" : "点击添加到当前分组"}`}
				onClick={() => onTogglePreset({ title: p.title, url: p.url })}
			>
				<SiteIcon url={p.url} color={p.color ?? siteColor(p.url)} letter={siteLetter(p.title, p.url)} />
				<span className="preset-info">
					<b className="ellipsis">{p.title}</b>
					<span className="meta ellipsis">{p.desc}</span>
				</span>
				<span className="preset-mark" aria-hidden>
					<Icon name={added ? "check" : "plus"} size="s" />
				</span>
			</button>
		);
	};

	return createPortal(
		<>
			<div className="modal-backdrop" onClick={onClose} />
			<section className={`modal add-site-modal${editing ? " edit-only" : ""}`} role="dialog" aria-modal="true" aria-label={editing ? "编辑网站" : "添加网站"}>
				<header className="asm-head">
					<span className="drawer-ico">
						<Icon name={editing ? "pencil" : "globe"} />
					</span>
					<div className="grow">
						<h2>{editing ? "编辑网站" : `添加网站到「${groupName}」`}</h2>
						{!editing && <p className="meta">自定义输入网址，或直接从下方 {PRESET_SITES.length} 个常用网站中一键添加</p>}
					</div>
					<button type="button" className="ib" title="关闭" aria-label="关闭" onClick={onClose}>
						<Icon name="x" size="l" />
					</button>
				</header>

				<form className="asm-custom" onSubmit={submitCustom}>
					<input
						className="inp asm-name"
						autoFocus={editing}
						placeholder="网站名称（可留空）"
						value={title}
						onChange={(e) => setTitle(e.target.value)}
					/>
					<input
						className="inp grow"
						placeholder="输入网址，如 zhihu.com 或 https://…"
						value={url}
						onChange={(e) => setUrl(e.target.value)}
					/>
					<button type="submit" className="btn primary" disabled={!url.trim()}>
						<Icon name={editing ? "check" : "plus"} size="s" />
						{editing ? "保存修改" : "添加网址"}
					</button>
				</form>

				{!editing && (
					<>
						<div className="asm-toolbar">
							<label className="search asm-search">
								<Icon name="search" size="s" />
								<input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索网站：名称、拼音、域名、分类…" />
								{query && (
									<button type="button" className="ib sm" aria-label="清空" onClick={() => setQuery("")}>
										<Icon name="x" size="s" />
									</button>
								)}
							</label>
							<div className="cats asm-cats">
								{CATS.map((c) => (
									<button type="button" key={c} className={c === cat ? "on" : ""} onClick={() => setCat(c)}>
										{c}
										<b>{counts.get(c) ?? 0}</b>
									</button>
								))}
							</div>
						</div>

						<div className="asm-body">
							{filtered.length === 0 ? (
								<div className="empty-tools">
									没有找到匹配「{query.trim()}」的内置网站 · 可直接在上方输入框添加任意网址
								</div>
							) : cat === ALL && !q ? (
								PRESET_CATEGORIES.map((category) => {
									const items = filtered.filter((p) => p.category === category);
									if (!items.length) return null;
									return (
										<div key={category} className="asm-sec">
											<div className="asm-sec-head">
												<h3>{category}</h3>
												<span className="meta">{items.length}</span>
											</div>
											<div className="preset-grid">{items.map(renderPreset)}</div>
										</div>
									);
								})
							) : (
								<div className="preset-grid">{filtered.map(renderPreset)}</div>
							)}
						</div>
					</>
				)}
			</section>
		</>,
		document.body,
	);
}

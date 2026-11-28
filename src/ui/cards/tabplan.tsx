// 标签整理方案: the model's tab-group plan, shown the way Chrome shows tab groups — a coloured group label, the tabs
// as small tab chips — with a proportion bar on top. Tabs can be focused (click) or marked to close (hover ×) before
// the plan is applied.
import { Check, Undo2, X } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { closeTabs, groupTabs } from "../../shared/browser";
import type { CardSpec, CardTab } from "../../shared/cards";
import { saveWorkspace } from "../../shared/features/workspace";
import { useAsyncAction } from "../hooks";
import { CardFrame, Empty, Status } from "./CardFrame";
import { useCanvas } from "./context";
import { Favicon } from "./parts";
import "./tabplan.css";

type Spec = Extract<CardSpec, { kind: "tab-plan" }>;

/** Chrome's tab group palette (chrome.tabGroups.Color). */
const GROUP_COLORS: Record<string, string> = {
	blue: "#3b82f6",
	red: "#ef4444",
	yellow: "#eab308",
	green: "#22c55e",
	pink: "#ec4899",
	purple: "#a855f7",
	cyan: "#06b6d4",
	orange: "#f97316",
	grey: "#94a3b8",
};

const groupColor = (color?: string) => GROUP_COLORS[color ?? "grey"] ?? GROUP_COLORS.grey;

async function focusTab(id: number) {
	try {
		const tab = await chrome.tabs.update(id, { active: true });
		if (tab?.windowId !== undefined) await chrome.windows.update(tab.windowId, { focused: true });
	} catch {
		/* the tab was closed since the plan was made */
	}
}

function TabChip({ tab, closing, locked, onToggle }: { tab?: CardTab; closing: boolean; locked: boolean; onToggle: () => void }) {
	if (!tab) return null;
	return (
		<span className={`tp-tab${closing ? " closing" : ""}`} title={`${tab.title}\n${tab.url}`}>
			<button type="button" className="tp-tab-main" onClick={() => void focusTab(tab.id)}>
				<Favicon url={tab.url} src={tab.favIconUrl} />
				<span className="ellipsis">{tab.title}</span>
			</button>
			{!locked && (
				<button type="button" className="tp-tab-x" aria-label={closing ? "保留这个标签" : "标记为关闭"} title={closing ? "保留" : "关闭这个标签"} onClick={onToggle}>
					{closing ? <Undo2 className="i" /> : <X className="i" />}
				</button>
			)}
		</span>
	);
}

export function TabPlanCard({ card }: { card: Spec }) {
	const canvas = useCanvas();
	const { groups, close } = card.plan;
	const tabById = new Map<number, CardTab>(card.tabs.map((t) => [t.id, t]));
	const [closeIds, setCloseIds] = useState(() => new Set(close.map((c) => c.tabId)));
	const [applied, setApplied] = useState(false);
	const [hover, setHover] = useState<number>();
	const action = useAsyncAction();
	const toggle = (id: number) =>
		setCloseIds((prev) => {
			const next = new Set(prev);
			if (!next.delete(id)) next.add(id);
			return next;
		});

	const kept = (ids: number[]) => ids.filter((id) => !closeIds.has(id) && tabById.has(id));
	const grouped = new Set(groups.flatMap((g) => g.tabIds));
	const flagged = new Set(close.map((c) => c.tabId));
	/** Tabs the plan leaves alone (neither grouped nor suggested for closing). */
	const untouched = card.tabs.filter((t) => !grouped.has(t.id) && !flagged.has(t.id));
	const loose = card.tabs.filter((t) => !grouped.has(t.id) && !closeIds.has(t.id)).length;

	const apply = () =>
		action.run(async () => {
			const count = await groupTabs(groups.map((g) => ({ ...g, tabIds: kept(g.tabIds) })));
			await closeTabs([...closeIds]);
			setApplied(true);
			canvas.report(`应用了标签分组（${groups.map((g) => g.name).join("、")}，共 ${count} 个标签），关闭了 ${closeIds.size} 个标签`);
		});
	const saveAll = () =>
		action.run(async () => {
			for (const g of groups) {
				const tabs = kept(g.tabIds).map((id) => {
					const t = tabById.get(id)!;
					return { url: t.url, title: t.title, favIconUrl: t.favIconUrl };
				});
				if (tabs.length) await saveWorkspace({ name: g.name, summary: g.reason, tabs });
			}
			canvas.report(`把 ${groups.length} 个分组存成了工作区`);
		});

	const segments = [
		...groups.map((g, i) => ({ key: `g${i}`, n: kept(g.tabIds).length, color: groupColor(g.color), cls: "", i })),
		{ key: "loose", n: loose, color: "", cls: " loose", i: -1 },
		{ key: "close", n: closeIds.size, color: "", cls: " close", i: -2 },
	].filter((s) => s.n > 0);

	return (
		<CardFrame
			icon="wand"
			tone="violet"
			title="标签整理方案"
			subtitle={`${card.tabs.length} 个标签 → ${groups.length} 组${closeIds.size ? ` · 关闭 ${closeIds.size} 个` : ""}${loose ? ` · ${loose} 个不分组` : ""}`}
			className="tp-body"
			footer={
				(groups.length > 0 || close.length > 0) && (
					<>
						<Status action={action} label="正在应用…" />
						<span className="grow" />
						{groups.length > 0 && (
							<button type="button" className="btn ghost sm" disabled={action.busy} onClick={saveAll}>
								每组存为工作区
							</button>
						)}
						<button type="button" className="btn primary sm" disabled={action.busy || applied} onClick={apply}>
							{applied ? (
								<>
									<Check className="i s" /> 已应用
								</>
							) : (
								`应用${groups.length ? "分组" : ""}${closeIds.size ? `${groups.length ? "并" : ""}关闭 ${closeIds.size} 个` : ""}`
							)}
						</button>
					</>
				)
			}
		>
			{groups.length === 0 && close.length === 0 && <Empty>标签页已经很整齐了。</Empty>}
			{segments.length > 1 && (
				<div className={`tp-bar${hover !== undefined ? " focus" : ""}`} aria-hidden>
					{segments.map((s) => (
						<span key={s.key} className={`tp-seg${s.cls}${s.i === hover ? " on" : ""}`} style={{ "--n": s.n, "--group": s.color } as CSSProperties} />
					))}
				</div>
			)}
			{groups.map((g, i) => {
				const n = kept(g.tabIds).length;
				return (
					<section
						key={g.name}
						className={`tp-group${n === 0 ? " empty" : ""}`}
						style={{ "--group": groupColor(g.color) } as CSSProperties}
						onMouseEnter={() => setHover(i)}
						onMouseLeave={() => setHover(undefined)}
					>
						<div className="tp-head">
							<span className="tp-chip">
								<span className="ellipsis">{g.name}</span>
								<b>{n}</b>
							</span>
							{g.reason && (
								<span className="tp-reason ellipsis" title={g.reason}>
									{g.reason}
								</span>
							)}
						</div>
						<div className="tp-tabs">
							{g.tabIds.map((id) => (
								<TabChip key={id} tab={tabById.get(id)} closing={closeIds.has(id)} locked={applied} onToggle={() => toggle(id)} />
							))}
						</div>
					</section>
				);
			})}
			{untouched.length > 0 && groups.length > 0 && (
				<section className="tp-group tp-loose" onMouseEnter={() => setHover(-1)} onMouseLeave={() => setHover(undefined)}>
					<div className="tp-head">
						<span className="tp-chip">
							<span className="ellipsis">保持不变</span>
							<b>{untouched.length}</b>
						</span>
						<span className="tp-reason">不属于任何任务组，留在原处</span>
					</div>
					<div className="tp-tabs">
						{untouched.map((t) => (
							<TabChip key={t.id} tab={t} closing={closeIds.has(t.id)} locked={applied} onToggle={() => toggle(t.id)} />
						))}
					</div>
				</section>
			)}
			{close.length > 0 && (
				<section className="tp-close" onMouseEnter={() => setHover(-2)} onMouseLeave={() => setHover(undefined)}>
					<div className="tp-close-head">
						建议关闭
						<span className="meta">已选 {close.filter((c) => closeIds.has(c.tabId)).length} / {close.length} · 取消勾选即保留</span>
					</div>
					{close.map((c) => {
						const t = tabById.get(c.tabId);
						const on = closeIds.has(c.tabId);
						return (
							<button type="button" key={c.tabId} className={`tp-close-row${on ? " on" : ""}`} aria-pressed={on} disabled={applied} onClick={() => toggle(c.tabId)}>
								<span className={`cb${on ? " on" : ""}`}>{on && <Check className="i" style={{ width: 10, height: 10, strokeWidth: 3 }} />}</span>
								<Favicon url={t?.url} src={t?.favIconUrl} />
								<span className="tp-close-title ellipsis" title={t?.url}>
									{t?.title ?? `标签 ${c.tabId}`}
								</span>
								<span className="tp-why ellipsis" title={c.reason}>
									{c.reason}
								</span>
							</button>
						);
					})}
				</section>
			)}
		</CardFrame>
	);
}

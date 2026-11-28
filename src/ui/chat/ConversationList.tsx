import { useState } from "react";
import { latest, remove } from "../../shared/db";
import type { Conversation } from "../../shared/types";
import { useStoreQuery } from "../hooks";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";

const DAY = 86_400_000;

const clock = (t: number) => new Date(t).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });

/** 今天 / 昨天 / 最近 7 天 / 最近 30 天 / 更早, counted from local midnight. */
function groupOf(t: number, today: number): string {
	if (t >= today) return "今天";
	if (t >= today - DAY) return "昨天";
	if (t >= today - 6 * DAY) return "最近 7 天";
	if (t >= today - 29 * DAY) return "最近 30 天";
	return "更早";
}

function stamp(t: number, group: string): string {
	if (group === "今天" || group === "昨天") return clock(t);
	return new Date(t).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });
}

/**
 * Past conversations grouped by day, searchable by title; picking one opens it in the shared thread. Conversations whose
 * AI is still working come first under 进行中, picked up exactly where they are.
 */
export function ConversationList({ onPick }: { onPick: () => void }) {
	const { thread } = useShell();
	const conversations = useStoreQuery(["conversations"], () => latest("conversations", 200), []);
	const [query, setQuery] = useState("");
	const q = query.trim().toLowerCase();
	const matches = (title: string) => !q || title.toLowerCase().includes(q);
	const running = thread.running.filter((r) => matches(r.title));
	const live = new Set(thread.running.map((r) => r.id));
	const shown = conversations.filter((c) => !live.has(c.id) && matches(c.title));
	const midnight = new Date().setHours(0, 0, 0, 0);
	const groups = new Map<string, Conversation[]>();
	for (const c of shown) {
		const g = groupOf(c.updatedAt, midnight);
		groups.set(g, [...(groups.get(g) ?? []), c]);
	}

	const open = async (id: string) => {
		await thread.openConversation(id);
		onPick();
	};
	// Stop it first, so a run still going cannot save the conversation back after it is deleted.
	const drop = async (id: string) => {
		thread.discard(id);
		await remove("conversations", id);
	};
	const del = (id: string) => (
		<button type="button" className="conv-del" title="删除这段对话" aria-label="删除这段对话" onClick={() => void drop(id)}>
			<Icon name="trash" size="s" />
		</button>
	);

	return (
		<div className="conv-list">
			<button
				type="button"
				className="conv-item new"
				onClick={() => {
					thread.newConversation();
					onPick();
				}}
			>
				<Icon name="plus" size="s" />
				<span className="grow">新对话</span>
			</button>
			{conversations.length > 6 && (
				<label className="conv-search">
					<Icon name="search" size="s" />
					<input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索历史对话" />
				</label>
			)}
			{conversations.length === 0 && running.length === 0 && <div className="meta conv-empty">还没有历史对话</div>}
			{q && shown.length === 0 && running.length === 0 && <div className="meta conv-empty">没有匹配「{query.trim()}」的对话</div>}
			{running.length > 0 && (
				<section className="conv-group">
					<h4>进行中</h4>
					{running.map((r) => (
						<div key={r.id} className={`conv-row running${r.waiting ? " waiting" : ""}${r.id === thread.conversationId ? " on" : ""}`}>
							<button type="button" className="conv-item" title={r.title} onClick={() => void open(r.id)}>
								<i className="run-dot" />
								<span className="grow ellipsis">{r.title}</span>
								<span className="meta">{r.waiting ? "等你确认" : "进行中"}</span>
							</button>
							{del(r.id)}
						</div>
					))}
				</section>
			)}
			{[...groups].map(([group, items]) => (
				<section key={group} className="conv-group">
					<h4>{group}</h4>
					{items.map((c) => (
						<div key={c.id} className={`conv-row${c.id === thread.conversationId ? " on" : ""}`}>
							<button type="button" className="conv-item" title={c.title} onClick={() => void open(c.id)}>
								<span className="grow ellipsis">{c.title}</span>
								<span className="meta">{stamp(c.updatedAt, group)}</span>
							</button>
							{del(c.id)}
						</div>
					))}
				</section>
			))}
		</div>
	);
}

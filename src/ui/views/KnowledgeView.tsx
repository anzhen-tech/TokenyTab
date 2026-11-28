import { type CSSProperties, useEffect, useState } from "react";
import { hostOf } from "../../shared/browser";
import { getAll, remove, update } from "../../shared/db";
import { type FolderStatus, getFolderStatus, grantFolderAccess, type LocalHit, searchLocalFiles } from "../../shared/features/localfiles";
import { addNote, enrichNote, searchNotes } from "../../shared/features/notes";
import { type HistoryResult, semanticHistorySearch } from "../../shared/features/workspace";
import type { Note } from "../../shared/types";
import { Empty, Status } from "../cards/CardFrame";
import { useAsyncAction, useStoreQuery } from "../hooks";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";

function NoteRow({ note, onTag }: { note: Note; onTag: (tag: string) => void }) {
	const [expanded, setExpanded] = useState(false);
	return (
		<div className="lib-col">
			<div className="lib-row">
				<span className="lib-tile" style={{ "--tone": note.url ? "var(--blue)" : "var(--orange)" } as CSSProperties}>
					<Icon name={note.url ? "globe" : "pencil"} size="s" />
				</span>
				<div className="grow">
					{note.url ? (
						<a href={note.url} target="_blank" rel="noreferrer" className="title">
							{note.title}
						</a>
					) : (
						<b>{note.title}</b>
					)}
					<div className="meta">
						{note.url ? `${hostOf(note.url)} · ` : ""}
						{new Date(note.createdAt).toLocaleDateString()}
					</div>
				</div>
				<button
					type="button"
					className="ib sm"
					title="重新整理"
					onClick={() => update("notes", note.id, (n) => ({ ...n, status: "pending" })).then(() => enrichNote(note.id))}
				>
					<Icon name="refresh" size="s" />
				</button>
				<button type="button" className="ib sm" title="删除" onClick={() => confirm(`删除「${note.title}」？`) && remove("notes", note.id)}>
					<Icon name="trash" size="s" />
				</button>
			</div>
			{note.status === "pending" && <div className="meta">AI 正在整理…</div>}
			{note.status === "error" && <div className="status error">整理失败：{note.error}</div>}
			{note.summary && <div className="summary">{note.summary}</div>}
			<div className="tags">
				{note.tags.map((t) => (
					<button type="button" key={t} className="tag" onClick={() => onTag(t)}>
						#{t}
					</button>
				))}
				<button type="button" className="pn-link" onClick={() => setExpanded(!expanded)}>
					{expanded ? "收起原文" : "原文"}
				</button>
			</div>
			{expanded && <pre>{note.content}</pre>}
		</div>
	);
}

export function KnowledgeView() {
	const { go } = useShell();
	const [query, setQuery] = useState("");
	const notes = useStoreQuery(
		["notes"],
		() => (query ? searchNotes(query, 50) : getAll("notes").then((all) => all.sort((a, b) => b.createdAt - a.createdAt))),
		[] as Note[],
		[query],
	);
	const [draft, setDraft] = useState("");
	const [historyQuery, setHistoryQuery] = useState("");
	const [history, setHistory] = useState<HistoryResult[]>();
	const [localQuery, setLocalQuery] = useState("");
	const [local, setLocal] = useState<LocalHit[]>();
	const action = useAsyncAction();
	const historyAction = useAsyncAction();
	const localAction = useAsyncAction();
	const [folder, setFolder] = useState<FolderStatus>();
	useEffect(() => void getFolderStatus().then(setFolder), []);

	return (
		<div className="pn-grid">
			<div className="pn span-all">
				<div className="pn-head">
					<span className="pn-ico">
						<Icon name="bookmark" />
					</span>
					<h3>
						收藏与笔记 <span className="meta">{notes.length} 条</span>
					</h3>
				</div>
				<div className="search">
					<Icon name="search" size="s" />
					<input value={query} placeholder={`在 ${notes.length} 条收藏中搜索标题、标签、摘要、原文…`} onChange={(e) => setQuery(e.target.value)} />
					{query && (
						<button type="button" className="ib sm" title="清除" onClick={() => setQuery("")}>
							<Icon name="x" size="s" />
						</button>
					)}
				</div>
				<div className="pn-compose">
					<textarea className="inp grow" rows={2} value={draft} placeholder="记一条笔记，AI 会自动摘要、打标签并关联已有内容" onChange={(e) => setDraft(e.target.value)} />
					<button
						type="button"
						className="btn primary"
						disabled={!draft.trim() || action.busy}
						onClick={() =>
							action.run(async () => {
								await addNote({ content: draft });
								setDraft("");
							})
						}
					>
						保存
					</button>
				</div>
				<Status action={action} />
				{notes.length === 0 && <Empty>{query ? "没有匹配的收藏。" : "在任意网页选中文字或右键页面，选择「保存到 TokenyTab」即可收藏。"}</Empty>}
				{notes.map((n) => (
					<NoteRow key={n.id} note={n} onTag={setQuery} />
				))}
			</div>

			<div className="pn">
				<div className="pn-head">
					<span className="pn-ico">
						<Icon name="history" />
					</span>
					<h3>找回浏览记忆</h3>
				</div>
				<input
					className="inp full"
					value={historyQuery}
					placeholder="上周看过的那个讲 React 缓存的文章"
					onChange={(e) => setHistoryQuery(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter" && !e.nativeEvent.isComposing && historyQuery.trim()) {
							void historyAction.run(async (signal) => setHistory(await semanticHistorySearch(historyQuery, { signal })));
						}
					}}
				/>
				<Status action={historyAction} />
				{history?.length === 0 && <Empty>没有找到。</Empty>}
				{history && history.length > 0 && (
					<div>
						{history.map((h) => (
							<div key={h.url} className="hit">
								<a href={h.url} target="_blank" rel="noreferrer">
									{h.title || h.url}
								</a>
								<div className="meta">
									{new Date(h.lastVisitTime).toLocaleString()}
									{h.reason ? ` · ${h.reason}` : ""}
								</div>
							</div>
						))}
					</div>
				)}
			</div>

			<div className="pn">
				<div className="pn-head">
					<span className="pn-ico">
						<Icon name="folder" />
					</span>
					<h3>本地文件夹</h3>
				</div>
				{!folder && (
					<p className="note">
						连接一个本地文件夹后，这里和 AI 对话中都能检索其中的文本文件，AI 生成的文件也会存进去。{" "}
						<button type="button" className="pn-link" onClick={() => go("settings")}>
							去设置连接
						</button>
					</p>
				)}
				{folder && !folder.readable && (
					<button
						type="button"
						className="btn sm"
						onClick={() =>
							localAction.run(async () => {
								await grantFolderAccess();
								setFolder(await getFolderStatus());
							})
						}
					>
						重新授权「{folder.name}」
					</button>
				)}
				{folder?.readable && (
					<>
						<input
							className="inp full"
							value={localQuery}
							placeholder={`在「${folder.name}」中搜索`}
							onChange={(e) => setLocalQuery(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === "Enter" && !e.nativeEvent.isComposing && localQuery.trim()) {
									void localAction.run(async () => setLocal(await searchLocalFiles(localQuery)));
								}
							}}
						/>
						{local?.length === 0 && <Empty>没有找到。</Empty>}
						{local && local.length > 0 && (
							<div>
								{local.map((h) => (
									<div key={h.path} className="hit">
										<div className="mono">{h.path}</div>
										<div className="meta">{h.snippet}</div>
									</div>
								))}
							</div>
						)}
					</>
				)}
				<Status action={localAction} />
			</div>
		</div>
	);
}

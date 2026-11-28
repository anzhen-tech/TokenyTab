import { type CSSProperties, useState } from "react";
import { hostOf } from "../../shared/browser";
import { getAll, remove } from "../../shared/db";
import { restoreWorkspace, saveCurrentWindow } from "../../shared/features/workspace";
import type { Workspace } from "../../shared/types";
import { Empty, Status } from "../cards/CardFrame";
import { useAsyncAction, useStoreQuery } from "../hooks";
import { Icon } from "../shell/Icon";

function WorkspaceRow({ ws }: { ws: Workspace }) {
	const [open, setOpen] = useState(false);
	return (
		<div className="lib-col">
			<div className="lib-row">
				<span className="lib-tile" style={{ "--tone": "var(--teal)" } as CSSProperties}>
					<Icon name="briefcase" size="s" />
				</span>
				<div className="grow">
					<b>{ws.name}</b>
					<div className="meta">
						{ws.tabs.length} 个标签 · {new Date(ws.createdAt).toLocaleString()}
						{ws.summary ? ` · ${ws.summary}` : ""}
					</div>
				</div>
				<button type="button" className="btn sm" onClick={() => restoreWorkspace(ws.id, true)}>
					<Icon name="play" size="s" />
					新窗口恢复
				</button>
				<button type="button" className="btn ghost sm" onClick={() => restoreWorkspace(ws.id, false)}>
					当前窗口打开
				</button>
				<button type="button" className="ib sm" title={open ? "收起" : "查看标签"} aria-expanded={open} onClick={() => setOpen(!open)}>
					<Icon name={open ? "chevd" : "chevr"} size="s" />
				</button>
				<button type="button" className="ib sm" title="删除" onClick={() => confirm(`删除工作区「${ws.name}」？`) && remove("workspaces", ws.id)}>
					<Icon name="trash" size="s" />
				</button>
			</div>
			{open && (
				<div className="tab-list">
					{ws.tabs.map((t) => (
						<a key={t.url} href={t.url} target="_blank" rel="noreferrer">
							<span>{t.title || t.url}</span>
							<span className="meta">{hostOf(t.url)}</span>
						</a>
					))}
				</div>
			)}
		</div>
	);
}

export function WorkspacesView() {
	const workspaces = useStoreQuery(["workspaces"], async () => (await getAll("workspaces")).sort((a, b) => b.createdAt - a.createdAt), [] as Workspace[]);
	const action = useAsyncAction();
	return (
		<div className="pn">
			<div className="pn-head">
				<span className="pn-ico">
					<Icon name="briefcase" />
				</span>
				<h3>
					已保存的工作区 <span className="meta">{workspaces.length} 个</span>
				</h3>
				<button type="button" className="btn primary sm" disabled={action.busy} onClick={() => action.run(() => saveCurrentWindow())}>
					<Icon name="plus" size="s" />
					保存当前窗口
				</button>
			</div>
			<p className="note">AI 会根据标签内容自动命名。</p>
			<Status action={action} />
			{workspaces.length === 0 && <Empty>还没有工作区。</Empty>}
			{workspaces.map((ws) => (
				<WorkspaceRow key={ws.id} ws={ws} />
			))}
		</div>
	);
}

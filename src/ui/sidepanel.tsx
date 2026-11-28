// Base styles load first so component CSS can refine them; motion and material layers load last.
import "./styles.css";
import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { getActiveWebTab, hostOf, type TabInfo } from "../shared/browser";
import { kvGet, kvSet } from "../shared/db";
import { saveCustomTool, draftFromPage, toolsForUrl } from "../shared/sitetools/store";
import { CanvasContext } from "./cards/context";
import { Composer } from "./chat/Composer";
import { PhotopeaHost } from "./chat/photopea";
import { ConversationList } from "./chat/ConversationList";
import { ThreadLog } from "./chat/ThreadLog";
import { useStoreQuery } from "./hooks";
import { useShell } from "./shell/context";
import { Icon } from "./shell/Icon";
import { ShellProvider } from "./shell/ShellProvider";
import "./motion.css";
import "./material.css";

const DISMISSED_KEY = "sidepanel-suggest-dismissed";

// Guards against double consumption (StrictMode re-runs effects; storage events can overlap).
let consuming = false;

/** The page in the active tab of the focused window, kept current as the user browses. */
function useActiveTab(): TabInfo | undefined {
	const [tab, setTab] = useState<TabInfo>();
	useEffect(() => {
		const refresh = () => void getActiveWebTab().then(setTab);
		const onUpdated = (_id: number, change: chrome.tabs.OnUpdatedInfo) => {
			if (change.url || change.title || change.status === "complete") refresh();
		};
		refresh();
		chrome.tabs.onActivated.addListener(refresh);
		chrome.tabs.onUpdated.addListener(onUpdated);
		chrome.windows.onFocusChanged.addListener(refresh);
		return () => {
			chrome.tabs.onActivated.removeListener(refresh);
			chrome.tabs.onUpdated.removeListener(onUpdated);
			chrome.windows.onFocusChanged.removeListener(refresh);
		};
	}, []);
	return tab;
}

/** Offer to turn the current site into a website tool when none exists for it. */
function SuggestTool({ tab }: { tab: TabInfo }) {
	const { siteTools, toast } = useShell();
	const dismissed = useStoreQuery<string[]>(["kv"], async () => (await kvGet<string[]>(DISMISSED_KEY)) ?? [], []);
	const host = hostOf(tab.url);
	const draft = useMemo(() => (/^https?:/.test(tab.url) ? draftFromPage(tab.url, tab.title) : undefined), [tab.url, tab.title]);
	if (!draft || !host || dismissed.includes(host) || toolsForUrl(siteTools, tab.url).length > 0) return null;
	const search = draft.action === "搜索";
	return (
		<div className="suggest-tool">
			<div className="row">
				<span className="zap">
					<Icon name="zap" filled />
				</span>
				<b className="grow ellipsis">把 {draft.site} 变成 AI 工具？</b>
			</div>
			<div className="meta">添加后，AI 可以在对话中直接使用这个网站：</div>
			<div className="cap">
				<Icon name={search ? "search" : "file"} size="s" className="muted" />
				{search ? `在 ${draft.site} 搜索` : "读取这个页面"}
				<span className="tag read">读取</span>
			</div>
			<div className="row">
				<button
					type="button"
					className="btn primary sm"
					onClick={async () => {
						await saveCustomTool(draft);
						toast(`已添加「${draft.site} · ${draft.action}」，AI 现在可以使用它`);
					}}
				>
					添加为网站工具
				</button>
				<span className="grow" />
				<button type="button" className="btn ghost sm" onClick={() => void kvSet(DISMISSED_KEY, [...dismissed, host])}>
					不再提示
				</button>
			</div>
		</div>
	);
}

function SidePanel() {
	const shell = useShell();
	const { thread, ask } = shell;
	const canvas = useMemo(() => shell.canvas("thread"), [shell.canvas]);
	const [historyOpen, setHistoryOpen] = useState(false);
	const tab = useActiveTab();
	/** Conversations still working while another one is shown. */
	const away = thread.running.filter((r) => r.id !== thread.conversationId);

	// Prompts handed over from the context menu ("问 TokenyTab").
	useEffect(() => {
		const consume = async () => {
			if (consuming) return;
			consuming = true;
			try {
				const { pendingPrompt } = await chrome.storage.session.get("pendingPrompt");
				if (typeof pendingPrompt !== "string") return;
				await chrome.storage.session.remove("pendingPrompt");
				setHistoryOpen(false);
				ask(pendingPrompt);
			} finally {
				consuming = false;
			}
		};
		void consume();
		const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
			if (area === "session" && changes.pendingPrompt?.newValue) void consume();
		};
		chrome.storage.onChanged.addListener(listener);
		return () => chrome.storage.onChanged.removeListener(listener);
	}, [ask]);

	return (
		<CanvasContext.Provider value={canvas}>
			<div className="v-side">
				<aside className="panel">
					<div className="panel-head">
						<img className="logo" src="/icons/icon.svg" alt="" />
						<b className="grow">TokenyTab</b>
						<button
							type="button"
							className={`ib sm hist-btn${historyOpen ? " on" : ""}`}
							title={away.length ? `历史对话 · ${away.length} 个对话正在进行` : "历史对话"}
							onClick={() => setHistoryOpen(!historyOpen)}
						>
							<Icon name="history" size="s" />
							{away.length > 0 && <i className={`run-dot${away.some((r) => r.waiting) ? " waiting" : ""}`} />}
						</button>
						<button
							type="button"
							className="ib sm"
							title="新对话"
							onClick={() => {
								thread.newConversation();
								setHistoryOpen(false);
							}}
						>
							<Icon name="pencil" size="s" />
						</button>
					</div>
					<div className="panel-log">
						{historyOpen ? (
							<ConversationList onPick={() => setHistoryOpen(false)} />
						) : (
							<>
								{tab && <SuggestTool tab={tab} />}
								{thread.messages.length === 0 && !thread.busy && (
									<div className="side-empty">
										<h2>这个页面，我能帮你做什么？</h2>
										<p className="meta">我能读取当前页面、你打开的其它标签、知识库和任务。用 @ 引用网站工具、标签页或笔记，用 / 调出指令与技能。</p>
									</div>
								)}
								<ThreadLog />
							</>
						)}
					</div>
					<Composer variant="side" />
				</aside>
			</div>
			<PhotopeaHost />
		</CanvasContext.Provider>
	);
}

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<ShellProvider surface="sidepanel" initialView="chat">
			<SidePanel />
		</ShellProvider>
	</StrictMode>,
);

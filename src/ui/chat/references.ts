// @-mention references: what the composer attaches to a prompt. `context` is what the model sees.
import { hostOf, type TabInfo } from "../../shared/browser";
import { agentToolName } from "../../shared/sitetools/store";
import type { SiteTool } from "../../shared/sitetools/types";
import type { Note, Workspace } from "../../shared/types";
import type { Reference } from "../thread/session";

const TOOL_CONTEXT_PREFIX = "网站工具";

/** A website tool mention tells the agent to use that tool for the request. */
export function toolReference(tool: SiteTool): Reference {
	return {
		id: `tool-${tool.id}`,
		label: tool.site,
		context: `${TOOL_CONTEXT_PREFIX}「${tool.site} · ${tool.action}」：用户指定用这个网站工具完成请求，请调用 ${agentToolName(tool)}。`,
	};
}

export function isToolReference(ref: { context: string }): boolean {
	return ref.context.startsWith(TOOL_CONTEXT_PREFIX);
}

export function tabReference(tab: TabInfo): Reference {
	return { id: `tab-${tab.id}`, label: tab.title.slice(0, 24) || hostOf(tab.url), context: `标签页 id=${tab.id} ${tab.title} ${tab.url}` };
}

export function workspaceReference(w: Workspace): Reference {
	return { id: `ws-${w.id}`, label: w.name, context: `工作区 id=${w.id} ${w.name}：${w.tabs.map((t) => `${t.title} ${t.url}`).join("；")}` };
}

export function noteReference(n: Note): Reference {
	return { id: `note-${n.id}`, label: n.title.slice(0, 24), context: `笔记 id=${n.id} ${n.title} ${n.url ?? ""}：${n.summary ?? n.content.slice(0, 300)}` };
}

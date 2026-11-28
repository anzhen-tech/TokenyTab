import { completeJSON, completeText } from "../ai/complete";
import { getAll, newId, put, update } from "../db";
import type { Widget, WidgetSpec } from "../types";

/** Widget spec contract shown to the model (prompt-side twin of the WidgetSpec type). */
export const WIDGET_SPEC_DOC = `小组件 spec 是以下之一（JSON）：
- {"type":"markdown","text":"Markdown 文本"}
- {"type":"links","links":[{"title":"...","url":"https://..."}]}
- {"type":"countdown","target":"ISO 日期时间","label":"距离…"}
- {"type":"clock","timezones":["Asia/Shanghai","America/New_York"]}
- {"type":"feed","url":"RSS/Atom 地址","limit":5}
- {"type":"json","url":"返回 JSON 的公开 API（无需密钥）","fields":[{"label":"BTC","path":"bitcoin.usd","prefix":"$"}],"refreshMinutes":5}
  path 用点号和数组下标，如 "data.0.price"。
- {"type":"prompt","prompt":"每次刷新让 AI 生成的内容，如 每日一句英文","refreshHours":24}`;

const SPEC_TYPES: Record<WidgetSpec["type"], true> = { markdown: true, links: true, countdown: true, clock: true, feed: true, json: true, prompt: true };

export async function addWidget(title: string, spec: WidgetSpec): Promise<Widget> {
	if (!Object.hasOwn(SPEC_TYPES, spec?.type)) throw new Error(`不支持的小组件类型：${String(spec?.type)}`);
	const widgets = await getAll("widgets");
	const widget: Widget = { id: newId(), title, spec, order: widgets.length, createdAt: Date.now() };
	await put("widgets", widget);
	return widget;
}

/** "给我一个追踪 BTC 和 NVDA 的卡片" -> widget spec. */
export async function generateWidget(request: string, signal?: AbortSignal): Promise<Widget> {
	const r = await completeJSON<{ title: string; spec: WidgetSpec }>({
		signal,
		system: `你根据用户需求生成新标签页小组件配置。${WIDGET_SPEC_DOC}\n优先使用无需 API Key 的公开数据源（如 api.coingecko.com、open.er-api.com）。`,
		prompt: `需求：${request}\n返回 {"title":"组件标题","spec":{...}}`,
	});
	return addWidget(r.title, r.spec);
}

export function readJsonPath(data: unknown, path: string): unknown {
	let cur: unknown = data;
	for (const key of path.split(".").filter(Boolean)) {
		if (cur === null || typeof cur !== "object") return undefined;
		cur = (cur as Record<string, unknown>)[key];
	}
	return cur;
}

/** Prompt widgets regenerate when their cache expires. */
export async function refreshPromptWidget(widget: Widget, force = false): Promise<string> {
	if (widget.spec.type !== "prompt") throw new Error("不是 prompt 小组件");
	const ttl = (widget.spec.refreshHours ?? 24) * 3600_000;
	if (!force && widget.cache && Date.now() - widget.cache.at < ttl) return widget.cache.text;
	const text = await completeText({
		system: "你为用户的新标签页小组件生成简短内容（≤120字，Markdown）。",
		prompt: `${widget.spec.prompt}\n当前时间：${new Date().toLocaleString("zh-CN")}`,
	});
	await update("widgets", widget.id, (w) => ({ ...w, cache: { at: Date.now(), text } }));
	return text;
}

import { useRef, useState } from "react";
import { BrowserDriver } from "../../shared/browserOps";
import { fillTemplate, runSiteTool } from "../../shared/sitetools/run";
import { saveCustomTool } from "../../shared/sitetools/store";
import type { SiteTool, SiteToolItems, SiteToolParam, SiteToolResult } from "../../shared/sitetools/types";
import { useAsyncAction } from "../hooks";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";
import { ToolIcon } from "./ToolIcon";
import "./tools.css";

type Exec = "read" | "app" | "api";

const EXECS: { id: Exec; title: string; hint: string }[] = [
	{ id: "read", title: "打开网址并读取", hint: "网址带参数，读取页面内容" },
	{ id: "app", title: "打开网页让 AI 操作", hint: "AI 在标签页里点击、输入" },
	{ id: "api", title: "调用接口", hint: "页面背后的 JSON 接口" },
];

const PARAM_RE = /\{(\w+)\}/g;

function blankTool(): SiteTool {
	return {
		id: `custom-${Date.now().toString(36)}`,
		site: "",
		action: "",
		category: "我创建的",
		icon: "",
		color: "#6a5cf6",
		domain: "",
		description: "",
		example: "",
		mode: "tab",
		kind: "read",
		url: "",
		params: [],
		custom: true,
	};
}

/** Hostname of a URL template ({param} placeholders replaced so it parses). */
function templateHost(url: string): string {
	try {
		return new URL(url.replace(PARAM_RE, "x")).hostname;
	} catch {
		return "";
	}
}

/** URL template editor: a textarea over a mirror that paints {param} placeholders. */
function TemplateInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
	const mirror = useRef<HTMLDivElement>(null);
	return (
		<div className="tpl">
			<div className="inp code tpl-mirror" ref={mirror} aria-hidden>
				{value.split(/(\{\w+\})/).map((part, i) => (i % 2 ? <span key={i} className="var">{part}</span> : part))}
				{"\n"}
			</div>
			<textarea
				className="inp code tpl-input"
				value={value}
				spellCheck={false}
				rows={2}
				placeholder="https://example.com/search?q={query}"
				onChange={(e) => onChange(e.target.value)}
				onScroll={(e) => {
					if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop;
				}}
			/>
		</div>
	);
}

function ResultView({ result }: { result: SiteToolResult }) {
	const chars = result.text.length;
	return (
		<>
			<div className="meta">
				返回给 AI 的内容 · {result.items.length} 条 · {chars >= 1000 ? `${(chars / 1000).toFixed(1)}k` : chars} 字 · {(result.durationMs / 1000).toFixed(1)}s
			</div>
			{result.items.map((item, i) => (
				<div className="res" key={`${item.url ?? ""}${i}`}>
					{item.url ? (
						<a className="t" href={item.url} target="_blank" rel="noreferrer">
							{item.title}
						</a>
					) : (
						<span className="t">{item.title}</span>
					)}
					{(item.snippet || item.meta?.length) && <span className="s">{[item.meta?.join(" · "), item.snippet].filter(Boolean).join(" · ")}</span>}
				</div>
			))}
			{!result.items.length && <pre className="res-text">{result.text.slice(0, 3000)}</pre>}
		</>
	);
}

export function AddToolModal() {
	const { toolDraft, siteTools, go, toast } = useShell();
	const [tool, setTool] = useState<SiteTool>(() => toolDraft ?? blankTool());
	const editing = !!toolDraft && siteTools.some((t) => t.id === toolDraft.id);
	const fromPage = !!toolDraft && !editing;
	const [args, setArgs] = useState<Record<string, string>>({});
	const [result, setResult] = useState<SiteToolResult>();
	const [saving, setSaving] = useState(false);
	const test = useAsyncAction();
	const driver = useRef<BrowserDriver>(null);

	const exec: Exec = tool.mode === "app" ? "app" : tool.mode === "api" ? "api" : "read";
	const act = tool.kind === "act";
	const url = tool.url ?? "";
	const urlParams = [...new Set([...url.matchAll(PARAM_RE)].map((m) => m[1]))];
	const host = templateHost(url);

	const patch = (p: Partial<SiteTool>) => {
		setTool((t) => ({ ...t, ...p }));
		setResult(undefined);
		test.clearError();
	};
	const setParams = (params: SiteToolParam[]) => patch({ params });
	const setParam = (i: number, p: Partial<SiteToolParam>) => setParams(tool.params.map((x, n) => (n === i ? { ...x, ...p } : x)));
	const setItems = (p: Partial<SiteToolItems>) => patch({ items: { path: "", title: "", ...tool.items, ...p } });

	const setUrl = (next: string) => {
		const names = [...new Set([...next.matchAll(PARAM_RE)].map((m) => m[1]))];
		const missing = names.filter((n) => !tool.params.some((p) => p.name === n));
		patch({ url: next, domain: templateHost(next) || tool.domain, params: [...tool.params, ...missing.map((name) => ({ name, description: "", required: true }))] });
	};
	const setExec = (e: Exec) => {
		const mode = e === "app" ? "app" : e === "api" ? "api" : tool.mode === "page" ? "page" : "tab";
		patch({ mode, kind: act ? "act" : e === "app" ? "app" : "read" });
	};
	const setAct = (on: boolean) => patch({ kind: on ? "act" : exec === "app" ? "app" : "read", confirm: on || undefined });

	/** The tool as it will be saved: derived fields filled, empty optional fields dropped. */
	const finalTool = (): SiteTool => {
		const site = tool.site.trim();
		const items = exec === "api" && tool.items?.title.trim() ? tool.items : undefined;
		return {
			...tool,
			site,
			action: tool.action.trim(),
			description: tool.description.trim(),
			example: tool.example.trim(),
			icon: [...site][0]?.toUpperCase() ?? "?",
			domain: host || tool.domain,
			url: url.trim(),
			params: tool.params.filter((p) => p.name.trim()).map((p) => ({ ...p, name: p.name.trim(), description: p.description.trim() || p.name.trim() })),
			items,
			linkPattern: exec === "read" ? tool.linkPattern?.trim() || undefined : undefined,
			instructions: exec === "app" ? tool.instructions?.trim() || undefined : undefined,
			custom: true,
		};
	};

	const problem = !tool.site.trim()
		? "填写网站名称"
		: !tool.action.trim()
			? "填写工具动作"
			: !tool.description.trim()
				? "告诉 AI 什么时候用它"
				: !host
					? "填写有效的网址模板（http/https）"
					: undefined;

	const run = () =>
		test.run(async (signal) => {
			setResult(undefined);
			const res = await runSiteTool(finalTool(), args, {
				signal,
				// Running a test is the user's explicit consent.
				confirm: async () => true,
				openForAgent: async (target) => {
					driver.current ??= new BrowserDriver(true);
					const snap = await driver.current.navigate(target, { active: true });
					return { tabId: snap.tabId, snapshot: snap.snapshot, title: snap.title };
				},
			});
			setResult(res);
		});

	const save = async () => {
		if (problem) return;
		setSaving(true);
		try {
			const saved = finalTool();
			await saveCustomTool(saved);
			toast(`已${editing ? "保存" : "添加"}并启用「${saved.site} · ${saved.action}」`);
			go("tools");
		} catch (err) {
			toast((err as Error).message);
			setSaving(false);
		}
	};

	const tested = !!result;
	const step = (n: number, label: string, state: "done" | "on" | "") => (
		<span className={state}>
			<b>{state === "done" ? "✓" : n}</b> {label}
		</span>
	);

	return (
		<>
			<div className="modal-backdrop" onClick={() => go("tools")} />
			<section className="modal v-addtool">
				<div className="m-left">
					<div className="row">
						<h2 className="grow at-title">{editing ? "编辑网站工具" : "添加网站工具"}</h2>
					</div>
					<div className="steps">
						{step(1, "选择网站", host ? "done" : "on")}
						<span className="line" />
						{step(2, "定义工具", tested ? "done" : host ? "on" : "")}
						<span className="line" />
						{step(3, "测试并启用", tested ? "on" : "")}
					</div>

					{fromPage && toolDraft && (
						<div className="src">
							<ToolIcon key={toolDraft.domain} tool={toolDraft} />
							<div className="grow">
								<b>从当前页面创建</b>
								<div className="meta mono ellipsis">{toolDraft.url}</div>
							</div>
							<span className="tag read">
								<Icon name="sparkles" size="s" className="tag-i" />
								{toolDraft.params.length ? "识别为搜索结果页" : "读取整个页面"}
							</span>
						</div>
					)}

					<h4 className="at-sec">基本信息</h4>
					<div className="field">
						<label>工具名称</label>
						<div className="row">
							<input className="inp grow" value={tool.site} placeholder="网站，如 知乎" onChange={(e) => patch({ site: e.target.value })} />
							<span className="muted">·</span>
							<input className="inp grow" value={tool.action} placeholder="动作，如 搜索" onChange={(e) => patch({ action: e.target.value })} />
						</div>
					</div>
					<div className="field">
						<label>告诉 AI 什么时候用它</label>
						<textarea
							className="inp at-desc"
							value={tool.description}
							placeholder="例如：在知乎搜索问题和回答，返回标题和摘要。适合了解中文社区对某个话题的看法。"
							onChange={(e) => patch({ description: e.target.value })}
						/>
					</div>
					<div className="field">
						<label>示例问题</label>
						<input className="inp" value={tool.example} placeholder="例如：大家怎么评价 MCP 协议" onChange={(e) => patch({ example: e.target.value })} />
					</div>
					<h4 className="at-sec">调用方式</h4>
					<div className="field">
						<label>执行方式</label>
						<div className="segs">
							{EXECS.map((e) => (
								<button type="button" key={e.id} className={exec === e.id ? "on" : ""} onClick={() => setExec(e.id)}>
									<b>{e.title}</b>
									<span>{e.hint}</span>
								</button>
							))}
						</div>
						{exec === "read" && (
							<label className="check">
								<input type="checkbox" checked={tool.mode === "page"} onChange={(e) => patch({ mode: e.target.checked ? "page" : "tab" })} />
								直接抓取网页（更快；不运行页面脚本，适合服务端渲染的网站）
							</label>
						)}
					</div>
					<div className="field">
						<label>网址模板</label>
						<TemplateInput value={url} onChange={setUrl} />
						<span className="meta">用 {"{参数名}"} 标出要填的部分，例如 {"{query}"}</span>
					</div>
					<div className="field">
						<label>参数</label>
						{tool.params.map((p, i) => (
							<div className="param" key={i}>
								<input className="at-pname mono" value={p.name} placeholder="name" onChange={(e) => setParam(i, { name: e.target.value.replace(/\W/g, "") })} />
								<input className="grow at-plain" value={p.description} placeholder="说明，如 搜索关键词" onChange={(e) => setParam(i, { description: e.target.value })} />
								{!urlParams.includes(p.name) && exec !== "app" && <span className="tag">未在网址中使用</span>}
								<label className="check">
									<input type="checkbox" checked={!!p.required} onChange={(e) => setParam(i, { required: e.target.checked || undefined })} />
									必填
								</label>
								<button type="button" className="ib sm" title="删除参数" onClick={() => setParams(tool.params.filter((_, n) => n !== i))}>
									<Icon name="x" size="s" />
								</button>
							</div>
						))}
						<button type="button" className="btn sm at-add" onClick={() => setParams([...tool.params, { name: "", description: "", required: true }])}>
							<Icon name="plus" size="s" />
							添加参数
						</button>
					</div>
					{exec === "read" && (
						<div className="field">
							<label>读取内容</label>
							<div className="param">
								<Icon name="check" size="s" className="ok-i" />
								<span className="grow">智能提取正文和结果列表（标题、链接、摘要）</span>
							</div>
							<input
								className="inp code"
								value={tool.linkPattern ?? ""}
								placeholder="可选：结果链接需匹配的正则，如 zhihu\.com/question/\d+"
								onChange={(e) => patch({ linkPattern: e.target.value })}
							/>
						</div>
					)}
					{exec === "app" && (
						<div className="field">
							<label>打开后让 AI 做什么</label>
							<textarea
								className="inp at-desc"
								value={tool.instructions ?? ""}
								placeholder="例如：在编辑器里粘贴内容，点击「生成」，读取结果。"
								onChange={(e) => patch({ instructions: e.target.value })}
							/>
						</div>
					)}
					{exec === "api" && (
						<div className="field">
							<label>结果字段（用 {"{字段}"} 引用每条数据，如 {"{name}"}、{"{price.final|cents}"}）</label>
							<div className="at-items">
								<input className="inp code" value={tool.items?.path ?? ""} placeholder="列表路径，如 data.items（留空 = 整个响应）" onChange={(e) => setItems({ path: e.target.value })} />
								<input className="inp code" value={tool.items?.title ?? ""} placeholder="标题，如 {name}" onChange={(e) => setItems({ title: e.target.value })} />
								<input className="inp code" value={tool.items?.url ?? ""} placeholder="链接，如 https://example.com/item/{id}" onChange={(e) => setItems({ url: e.target.value || undefined })} />
								<input className="inp code" value={tool.items?.snippet ?? ""} placeholder="摘要，如 {description}" onChange={(e) => setItems({ snippet: e.target.value || undefined })} />
							</div>
						</div>
					)}
					<h4 className="at-sec">权限</h4>
					<div className="field">
						<div className="perm">
							<button type="button" className={`param${act ? "" : " on"}`} onClick={() => setAct(false)}>
								<Icon name="shield" size="s" />
								<span className="grow">只读，不需要确认</span>
							</button>
							<button type="button" className={`param${act ? " on" : ""}`} onClick={() => setAct(true)}>
								<Icon name="pencil" size="s" />
								<span className="grow">会修改网站上的内容，每次执行前请你确认</span>
							</button>
						</div>
						<label className="check">
							<input type="checkbox" checked={!!tool.login} onChange={(e) => patch({ login: e.target.checked || undefined })} />
							需要登录 · 使用你在 {host || "该网站"} 的登录态
						</label>
					</div>
				</div>

				<div className="m-right">
					<div className="row">
						<b className="grow">测试</b>
						<button type="button" className="ib sm" title="关闭" onClick={() => go("tools")}>
							<Icon name="x" size="s" />
						</button>
					</div>
					<div className="at-run">
						{tool.params
							.filter((p) => p.name.trim())
							.map((p) => (
								<label className="inp at-arg" key={p.name}>
									<span className="mono at-pname-v">{p.name}</span>
									<span className="muted">=</span>
									<input value={args[p.name] ?? ""} placeholder={p.description || p.name} onChange={(e) => setArgs({ ...args, [p.name]: e.target.value })} />
								</label>
							))}
						<div className="row">
							<span className="meta grow">{exec === "app" ? "会在新标签页里打开网页" : exec === "read" && tool.mode === "tab" ? "会在后台标签页里打开并读取，然后关闭" : ""}</span>
							<button type="button" className="btn primary" disabled={!host || test.busy} onClick={() => void run()}>
								<Icon name="play" size="s" />
								{test.busy ? "运行中…" : "运行"}
							</button>
						</div>
					</div>
					<div className="result-box">
						{test.busy && <div className="meta ellipsis">正在运行 {fillTemplate(url, args)}</div>}
						{test.error && <div className="res err">{test.error}</div>}
						{result && <ResultView result={result} />}
						{!test.busy && !test.error && !result && <div className="meta">填好参数点「运行」，这里会显示返回给 AI 的内容。</div>}
					</div>
					<div className="row">
						<span className="meta grow">{problem ?? (host ? `保存后会出现在导航「${host.replace(/^www\./, "")}」的角标和 @ 列表里` : "")}</span>
						<button type="button" className="btn" onClick={() => go("tools")}>
							取消
						</button>
						<button type="button" className="btn primary" disabled={!!problem || saving} onClick={() => void save()}>
							保存并启用
						</button>
					</div>
				</div>
			</section>
		</>
	);
}

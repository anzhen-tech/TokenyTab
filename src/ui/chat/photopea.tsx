// Photopea bridge over its postMessage API (https://www.photopea.com/api). Photopea answers every
// processed message with "done"; an ArrayBuffer message opens a file; `app.echoToOE(s)` posts a string
// back and `saveToOE` posts the exported file back as an ArrayBuffer.
// Two modes: one-shot hidden jobs (the photopea-edit website tool) and a visible multi-step session
// (photopea_* agent tools) docked over the conversation so the user watches the agent work.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PhotopeaDoc, PhotopeaSession, PhotopeaStepResult } from "../../shared/ai/photopeaTools";
import type { PhotopeaRequest } from "../../shared/sitetools/run";
import { Icon } from "../shell/Icon";
import "./photopea.css";

const ORIGIN = "https://www.photopea.com";
/** The bare URL is now a landing page; a `#<json config>` hash boots the editor and its message API. */
const EDITOR_URL = `${ORIGIN}/#${encodeURIComponent(JSON.stringify({ environment: {} }))}`;
const TIMEOUT_MS = 120_000;
const EXPORT: Record<PhotopeaRequest["format"], { arg: string; mime: string }> = {
	png: { arg: "png", mime: "image/png" },
	jpg: { arg: "jpg:0.92", mime: "image/jpeg" },
	webp: { arg: "webp:0.92", mime: "image/webp" },
};

interface Job {
	id: number;
	req: PhotopeaRequest;
	resolve: (blob: Blob) => void;
	reject: (err: Error) => void;
}

let startJob: ((job: Omit<Job, "id">) => void) | undefined;
let queue: Promise<unknown> = Promise.resolve();

/** Run a Photopea script (on `req.image` when given) and return the exported image. Jobs run one at a time. */
export function runPhotopea(req: PhotopeaRequest): Promise<Blob> {
	const run = () => {
		const { promise, resolve, reject } = Promise.withResolvers<Blob>();
		if (!startJob) reject(new Error("Photopea 需要在对话界面中运行：请打开对话后重试"));
		else if (req.signal?.aborted) reject(new DOMException("已取消", "AbortError"));
		else startJob({ req, resolve, reject });
		return promise;
	};
	const result = queue.then(run, run);
	queue = result.catch(() => undefined);
	return result;
}

// ── Visible session ─────────────────────────────────────────────

const BOOT_MS = 60_000;
const STEP_MS = 45_000;
const PREVIEW_MAX = 960;
const ERR = "__tt_error:";
const DOC = "__tt_doc:";

/** Echoes the active document and its layer tree as one JSON line (LayerKind numbers mapped to names). */
const INSPECT_SCRIPT = `(function(){try{if(!app.documents.length){app.echoToOE("${DOC}null");return;}
var d=app.activeDocument,L=[],K={};try{for(var k in LayerKind)K[LayerKind[k]]=k;}catch(e){}
var n=function(v){return Math.round(v!=null&&v.value!==undefined?v.value:Number(v));};
function walk(ls,depth){for(var i=0;i<ls.length&&L.length<80;i++){var l=ls[i];var b=null;var t=null;
try{b=[n(l.bounds[0]),n(l.bounds[1]),n(l.bounds[2]),n(l.bounds[3])];}catch(e){b=null;}
if(K[l.kind]=="TEXT"){try{t=String(l.textItem.contents);}catch(e){t=null;}}
L.push({name:l.name,kind:l.typename=="LayerSet"?"GROUP":String(K[l.kind]||l.kind||l.typename),visible:!!l.visible,depth:depth,bounds:b,text:t});
if(l.layers&&l.layers.length&&depth<4)walk(l.layers,depth+1);}}
walk(d.layers,0);var a=null;try{a=d.activeLayer.name;}catch(e){}
app.echoToOE("${DOC}"+JSON.stringify({name:d.name,width:n(d.width),height:n(d.height),layers:L,activeLayer:a}));
}catch(e){app.echoToOE("${ERR}"+e);}})();`;

/**
 * Photopea runs scripts in its own interpreter (no eval) and silently drops scripts that fail to parse:
 * exceptions come back as an ERR echo, and a missing end token (Reply.incomplete) means the script never ran to its end.
 */
const wrap = (script: string) => `try{\n${script}\n}catch(e){app.echoToOE("${ERR}"+(e&&e.message?e.message:e));}`;

interface SessionView {
	id: number;
	busy: boolean;
	status: string;
	steps: number;
	minimized: boolean;
}

/**
 * What one posted message produced. Photopea's "done" is not a reliable end marker (creating a document
 * emits an extra "done" before the rest of the script runs), so scripts end with a unique `token` echo.
 */
interface Reply {
	echoes: string[];
	buffers: ArrayBuffer[];
	token?: string;
	needBuffer: boolean;
	/** A "done" came but the token never did: the script did not run to its end (e.g. a syntax error). */
	incomplete: boolean;
	ended: boolean;
	timer?: number;
	done: () => void;
	fail: (err: Error) => void;
}

let view: SessionView | undefined;
const viewListeners = new Set<() => void>();
let sessionFrame: HTMLIFrameElement | null = null;
let booted: PromiseWithResolvers<void> | undefined;
let ready = false;
let reply: Reply | undefined;
let steps: Promise<unknown> = Promise.resolve();
let hosts = 0;
let sessionIds = 0;
let tokens = 0;
/** How long a "done" may precede the end token before the script is taken as aborted. */
const TOKEN_GRACE_MS = 1500;
/** How long an exported file may trail the end token. */
const BUFFER_GRACE_MS = 5000;

function setView(next: SessionView | undefined) {
	view = next;
	for (const fn of viewListeners) fn();
}

function patchView(patch: Partial<SessionView>) {
	if (view) setView({ ...view, ...patch });
}

function subscribeView(fn: () => void): () => void {
	viewListeners.add(fn);
	return () => {
		viewListeners.delete(fn);
	};
}

function setSessionFrame(el: HTMLIFrameElement | null) {
	sessionFrame = el;
}

function onSessionMessage(e: MessageEvent) {
	if (e.origin !== ORIGIN || !sessionFrame || e.source !== sessionFrame.contentWindow) return;
	const r = reply;
	if (e.data === "done" && !ready) {
		ready = true;
		booted?.resolve();
		return;
	}
	if (!r) return;
	if (e.data instanceof ArrayBuffer) {
		r.buffers.push(e.data);
		if (r.ended) r.done();
	} else if (e.data === "done") {
		if (!r.token) r.done();
		else if (!r.ended && r.timer === undefined) {
			r.timer = window.setTimeout(() => {
				r.incomplete = true;
				r.done();
			}, TOKEN_GRACE_MS);
		}
	} else if (typeof e.data === "string") {
		if (e.data !== r.token) return void r.echoes.push(e.data);
		r.ended = true;
		clearTimeout(r.timer);
		if (!r.needBuffer || r.buffers.length || r.echoes.some((s) => s.startsWith(ERR))) r.done();
		else r.timer = window.setTimeout(r.done, BUFFER_GRACE_MS);
	}
}

/** Settles with `promise`, or rejects on timeout / abort. */
function guarded<T>(promise: Promise<T>, signal: AbortSignal | undefined, ms: number, timeoutMessage: string): Promise<T> {
	const out = Promise.withResolvers<T>();
	const timer = setTimeout(() => out.reject(new Error(timeoutMessage)), ms);
	const onAbort = () => out.reject(new DOMException("已取消", "AbortError"));
	if (signal?.aborted) onAbort();
	signal?.addEventListener("abort", onAbort, { once: true });
	promise.then(out.resolve, out.reject).finally(() => {
		clearTimeout(timer);
		signal?.removeEventListener("abort", onAbort);
	});
	return out.promise;
}

/**
 * Post one message to the session editor and collect what it sends back (serialized). Scripts get an end
 * token; `needBuffer` waits for the file a saveToOE in the script posts.
 */
function send(message: string | ArrayBuffer, signal?: AbortSignal, needBuffer = false): Promise<Reply> {
	const run = async () => {
		if (!booted) throw new Error("Photopea 会话已关闭");
		await guarded(booted.promise, signal, BOOT_MS, "Photopea 载入超时，请检查网络后重试");
		const win = sessionFrame?.contentWindow;
		if (!win) throw new Error("Photopea 会话已关闭");
		const answered = Promise.withResolvers<void>();
		const token = typeof message === "string" ? `__tt_end:${++tokens}` : undefined;
		const r: Reply = { echoes: [], buffers: [], token, needBuffer, incomplete: false, ended: false, done: answered.resolve, fail: answered.reject };
		reply = r;
		win.postMessage(token ? `${message}\n;app.echoToOE("${token}");` : message, ORIGIN);
		try {
			await guarded(answered.promise, signal, STEP_MS, "Photopea 响应超时");
		} finally {
			clearTimeout(r.timer);
			if (reply === r) reply = undefined;
		}
		return r;
	};
	const result = steps.then(run, run);
	steps = result.catch(() => undefined);
	return result;
}

function closeSession() {
	const closed = new Error("Photopea 会话已关闭");
	reply?.fail(closed);
	booted?.reject(closed);
	booted = undefined;
	ready = false;
	setView(undefined);
}

async function ensureSession(signal?: AbortSignal): Promise<void> {
	if (!view) {
		if (!hosts) throw new Error("Photopea 需要在对话界面中运行：请打开对话后重试");
		ready = false;
		booted = Promise.withResolvers<void>();
		booted.promise.catch(() => undefined);
		setView({ id: ++sessionIds, busy: true, status: "正在载入 Photopea…", steps: 0, minimized: false });
	}
	if (!booted) throw new Error("Photopea 会话已关闭");
	await guarded(booted.promise, signal, BOOT_MS, "Photopea 载入超时，请检查网络后重试");
}

function parseDoc(echoes: string[]): PhotopeaDoc | undefined {
	const line = echoes.find((s) => s.startsWith(DOC));
	if (!line || line === `${DOC}null`) return undefined;
	const doc = JSON.parse(line.slice(DOC.length)) as PhotopeaDoc;
	// Photopea's interpreter can carry a text value onto non-text layers; only TEXT layers have one.
	doc.layers = doc.layers.map((l) => ({ ...l, bounds: l.bounds ?? undefined, text: l.kind === "TEXT" ? (l.text ?? undefined) : undefined }));
	doc.activeLayer = doc.activeLayer ?? undefined;
	return doc;
}

/** The document rendered small enough for a chat card (and a vision model). */
async function renderPreview(signal?: AbortSignal): Promise<Blob | undefined> {
	const buffer = (await send('app.activeDocument.saveToOE("png");', signal, true)).buffers[0];
	if (!buffer) return undefined;
	const bitmap = await createImageBitmap(new Blob([buffer], { type: "image/png" }));
	const scale = Math.min(1, PREVIEW_MAX / Math.max(bitmap.width, bitmap.height));
	const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
	canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	return canvas.convertToBlob({ type: "image/webp", quality: 0.85 });
}

/** Text layers lay out asynchronously (font loading): poll until they have a size before rendering the preview. */
async function observe(signal?: AbortSignal): Promise<Pick<PhotopeaStepResult, "doc" | "preview">> {
	let doc: PhotopeaDoc | undefined;
	for (let i = 0; i < 12; i++) {
		doc = parseDoc((await send(INSPECT_SCRIPT, signal)).echoes);
		const laying = doc?.layers.some((l) => l.kind === "TEXT" && l.text && l.bounds && l.bounds[2] <= l.bounds[0]);
		if (!laying) break;
		const pause = Promise.withResolvers<void>();
		setTimeout(pause.resolve, 400);
		await pause.promise;
	}
	return { doc, preview: doc ? await renderPreview(signal) : undefined };
}

/** One agent step, shown in the panel's status line while it runs. */
async function step<T>(label: string, signal: AbortSignal | undefined, fn: () => Promise<T>): Promise<T> {
	await ensureSession(signal);
	patchView({ busy: true, status: `AI 正在操作 · ${label}` });
	try {
		const out = await fn();
		patchView({ busy: false, status: `已完成：${label}`, steps: (view?.steps ?? 0) + 1 });
		return out;
	} catch (err) {
		patchView({ busy: false, status: `出错：${label}` });
		throw err;
	}
}

/** The visible editor session behind the photopea_* tools. */
export const photopeaSession: PhotopeaSession = {
	open: (source, signal) =>
		step(source.image ? "打开图片" : `新建 ${source.width}×${source.height} 画布`, signal, async () => {
			if (source.image) await send(await source.image.arrayBuffer(), signal);
			else {
				const size = `${source.width ?? 1080}, ${source.height ?? 1080}, 72, "TokenyTab"`;
				const fill = source.transparent ? "DocumentFill.TRANSPARENT" : "DocumentFill.WHITE";
				await send(wrap(`try{app.documents.add(${size}, NewDocumentMode.RGB, ${fill});}catch(e){app.documents.add(${size});}`), signal);
			}
			return { echoes: [], ...(await observe(signal)) };
		}),
	run: async (script, label, signal) => {
		const result = await step(label, signal, async () => {
			const r = await send(wrap(script), signal);
			const thrown = r.echoes.find((s) => s.startsWith(ERR))?.slice(ERR.length);
			const error = thrown ?? (r.incomplete ? "脚本没有执行完（可能有语法错误，或用了 Photopea 不支持的写法）" : undefined);
			return { echoes: r.echoes.filter((s) => !s.startsWith(ERR)), error, ...(await observe(signal)) };
		});
		if (result.error) patchView({ status: `脚本出错：${label}` });
		return result;
	},
	inspect: (signal) => step("查看文档", signal, async () => ({ echoes: [], ...(await observe(signal)) })),
	exportImage: (format, signal) =>
		step(`导出 ${format.toUpperCase()}`, signal, async () => {
			const buffer = (await send(wrap(`app.activeDocument.saveToOE("${EXPORT[format].arg}");`), signal, true)).buffers[0];
			if (!buffer) throw new Error("Photopea 没有导出图片：当前没有打开的文档");
			return new Blob([buffer], { type: EXPORT[format].mime });
		}),
	close: closeSession,
};

/** The docked editor: the live Photopea iframe, the agent's current step, collapse and end controls. */
function SessionPanel({ session }: { session: SessionView }) {
	return (
		<section className={`pp-session${session.minimized ? " min" : ""}${session.busy ? " busy" : ""}`} aria-label="Photopea 编辑会话">
			<header className="pp-head">
				<span className="pp-logo">
					<Icon name="image" size="s" />
				</span>
				<div className="pp-title">
					<b>Photopea</b>
					<span className="pp-status">
						{session.busy && <span className="spinner" />}
						<span className="ellipsis">{session.status}</span>
					</span>
				</div>
				{session.steps > 0 && <span className="meta">{session.steps} 步</span>}
				<button type="button" className="ib sm" title={session.minimized ? "展开编辑器" : "收起编辑器"} onClick={() => patchView({ minimized: !session.minimized })}>
					<Icon name={session.minimized ? "up" : "chevd"} size="s" />
				</button>
				<button type="button" className="ib sm" title="结束 Photopea 会话" onClick={closeSession}>
					<Icon name="x" size="s" />
				</button>
			</header>
			<div className="pp-body">
				<iframe key={session.id} ref={setSessionFrame} src={EDITOR_URL} title="Photopea 编辑器" allow="clipboard-read; clipboard-write" />
			</div>
		</section>
	);
}

/**
 * Hosts the hidden one-shot iframe while a job runs, and the visible session panel while a session is
 * active. Mounted by the chat view and the side panel.
 */
export function PhotopeaHost() {
	const [job, setJob] = useState<Job>();
	const frame = useRef<HTMLIFrameElement>(null);
	const session = useSyncExternalStore(subscribeView, () => view);

	useEffect(() => {
		let n = 0;
		const start = (j: Omit<Job, "id">) => setJob({ ...j, id: ++n });
		startJob = start;
		hosts++;
		window.addEventListener("message", onSessionMessage);
		return () => {
			if (startJob === start) startJob = undefined;
			hosts--;
			window.removeEventListener("message", onSessionMessage);
			if (!hosts) closeSession();
		};
	}, []);

	useEffect(() => {
		if (!job) return;
		const { req } = job;
		let phase: "load" | "open" | "script" = "load";
		let output: ArrayBuffer | undefined;
		let settled = false;

		const post = (message: string | ArrayBuffer) => frame.current?.contentWindow?.postMessage(message, ORIGIN);
		const runScript = () => {
			phase = "script";
			post(`${req.script}\n;app.activeDocument.saveToOE("${EXPORT[req.format].arg}");`);
		};
		const finish = (result: Blob | Error) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			window.removeEventListener("message", onMessage);
			req.signal?.removeEventListener("abort", onAbort);
			if (result instanceof Blob) job.resolve(result);
			else job.reject(result);
			setJob((current) => (current === job ? undefined : current));
		};
		const onMessage = (e: MessageEvent) => {
			if (e.origin !== ORIGIN || e.source !== frame.current?.contentWindow) return;
			if (e.data instanceof ArrayBuffer) {
				if (phase === "script") output = e.data;
				return;
			}
			if (e.data !== "done") return;
			if (phase === "load") {
				if (req.image) {
					phase = "open";
					void req.image.arrayBuffer().then(post);
				} else runScript();
			} else if (phase === "open") runScript();
			else finish(output ? new Blob([output], { type: EXPORT[req.format].mime }) : new Error("Photopea 没有导出图片：请检查脚本（需要有打开的文档）"));
		};
		const onAbort = () => finish(new DOMException("已取消", "AbortError"));
		const timer = setTimeout(() => finish(new Error("Photopea 处理超时")), TIMEOUT_MS);
		window.addEventListener("message", onMessage);
		req.signal?.addEventListener("abort", onAbort);
		return () => finish(new Error("Photopea 已关闭"));
	}, [job]);

	return (
		<>
			{job && <iframe key={job.id} ref={frame} src={EDITOR_URL} title="Photopea" className="photopea-frame" aria-hidden tabIndex={-1} />}
			{session && <SessionPanel session={session} />}
		</>
	);
}

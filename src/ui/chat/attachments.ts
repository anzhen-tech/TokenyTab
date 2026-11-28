// Composer attachments: screenshots and uploaded files.
import { newId } from "../../shared/db";
import type { ImageAttachment, Reference } from "../thread/session";

/** An image waiting in the composer; `url` is its preview. */
export interface PendingImage extends ImageAttachment {
	id: string;
	name: string;
	url: string;
}

const MAX_TEXT_FILE_CHARS = 20000;
const TEXT_FILE = /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|html?|ya?ml|toml|ini|log|js|jsx|ts|tsx|py|java|go|rs|c|cc|cpp|h|cs|rb|php|sh|sql|css|scss)$/i;

function fromDataUrl(dataUrl: string, name: string): PendingImage {
	const [head, data] = dataUrl.split(",", 2);
	const mimeType = head.match(/^data:([^;]+)/)?.[1] ?? "image/png";
	return { id: newId(), name, data, mimeType, url: dataUrl };
}

const ALL_SITES: chrome.permissions.Permissions = { origins: ["<all_urls>"] };

/**
 * The visible tab of the last focused browser window. Capturing needs site access, which Chrome lets users withhold
 * (扩展程序 → 网站访问权限：点击时 / 仅限特定网站); then it is asked for again. Call from a click: the permission
 * prompt needs the user's gesture.
 */
export async function captureScreenshot(): Promise<PendingImage> {
	if (!(await chrome.permissions.contains(ALL_SITES)) && !(await chrome.permissions.request(ALL_SITES))) {
		throw new Error("需要允许 TokenyTab 读取网页内容才能截图");
	}
	const win = await chrome.windows.getLastFocused({ windowTypes: ["normal"] });
	try {
		const dataUrl = await chrome.tabs.captureVisibleTab(win.id, { format: "png" });
		return fromDataUrl(dataUrl, `截图 ${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`);
	} catch (err) {
		// chrome://, the Web Store and other extensions' pages cannot be captured by any extension.
		if (/chrome:\/\/|chrome-extension:|webstore|Cannot access/i.test((err as Error).message)) throw new Error("浏览器内置页面和其他扩展的页面不能截图，请切换到普通网页再试");
		throw err;
	}
}

/** Images become attachments, text files become references; anything else is rejected. */
export async function readFile(file: File): Promise<{ image: PendingImage } | { reference: Reference }> {
	if (file.type.startsWith("image/")) {
		const reader = new FileReader();
		const { promise, resolve, reject } = Promise.withResolvers<string>();
		reader.onload = () => resolve(reader.result as string);
		reader.onerror = () => reject(reader.error ?? new Error(`无法读取 ${file.name}`));
		reader.readAsDataURL(file);
		return { image: fromDataUrl(await promise, file.name) };
	}
	if (file.type.startsWith("text/") || /json|xml|javascript|yaml/.test(file.type) || TEXT_FILE.test(file.name)) {
		const text = await file.text();
		const clipped = text.length > MAX_TEXT_FILE_CHARS ? `${text.slice(0, MAX_TEXT_FILE_CHARS)}\n…（已截断，共 ${text.length} 字）` : text;
		return { reference: { id: `file-${newId()}`, label: file.name, context: `文件「${file.name}」内容：\n${clipped}` } };
	}
	throw new Error(`暂不支持「${file.name}」：只能添加图片或文本文件`);
}

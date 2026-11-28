// Plain-text files the AI writes for the user: Markdown, text, CSV, HTML and JSON. The content is the file, so no
// libraries are needed: a Blob, downloaded or saved into the local folder (localfiles.ts).

export const FILE_FORMATS = {
	md: { label: "Markdown", mime: "text/markdown;charset=utf-8" },
	txt: { label: "纯文本", mime: "text/plain;charset=utf-8" },
	csv: { label: "CSV 表格", mime: "text/csv;charset=utf-8" },
	html: { label: "网页", mime: "text/html;charset=utf-8" },
	json: { label: "JSON", mime: "application/json;charset=utf-8" },
} as const;

export type FileFormat = keyof typeof FILE_FORMATS;

export const FILE_FORMAT_IDS = Object.keys(FILE_FORMATS) as [FileFormat, ...FileFormat[]];

const ALIASES: Record<string, FileFormat> = { markdown: "md", text: "txt", htm: "html" };

const asFormat = (v: string | undefined): FileFormat | undefined => {
	const key = v?.toLowerCase();
	return key ? (key in FILE_FORMATS ? (key as FileFormat) : ALIASES[key]) : undefined;
};

/** The format named explicitly, else the one of the name's extension; Markdown when neither says. */
export function resolveFormat(name: string, format?: string): FileFormat {
	return asFormat(format) ?? asFormat(name.match(/\.([a-z]+)$/i)?.[1]) ?? "md";
}

/** A file name that works on Windows, macOS and Linux, ending in the format's extension: no folders, no reserved characters.
 *  Only a format extension is replaced, so a title like "入门 Next.js" keeps its ".js". */
export function fileName(name: string, format: FileFormat): string {
	const base =
		name
			.replace(/\.([a-z]+)$/i, (ext, id: string) => (asFormat(id) ? "" : ext))
			// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are not allowed in file names
			.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
			.replace(/\s+/g, " ")
			.trim()
			.replace(/^\.+/, "")
			.slice(0, 80) || "文件";
	return `${base}.${format}`;
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/** The text as written to disk: an HTML fragment becomes a complete UTF-8 page. */
export function fileText(content: string, format: FileFormat, title: string): string {
	if (format !== "html" || /<html[\s>]/i.test(content)) return content;
	return `<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(title)}</title>\n</head>\n<body>\n${content}\n</body>\n</html>\n`;
}

/** The file to save. CSV starts with a BOM, so Excel reads UTF-8 (Chinese) instead of showing garbled text. */
export function fileBlob(content: string, format: FileFormat, title: string): Blob {
	const text = fileText(content, format, title);
	return new Blob([format === "csv" && !text.startsWith("\uFEFF") ? `\uFEFF${text}` : text], { type: FILE_FORMATS[format].mime });
}

/** Download `blob` as `name`; Chrome's download settings decide whether it asks where to save. */
export function downloadBlob(blob: Blob, name: string): void {
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Rows of a CSV text (quoted cells, "" escapes, newlines inside quotes), at most `maxRows`. */
export function parseCsv(text: string, maxRows = Number.POSITIVE_INFINITY): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = "";
	let quoted = false;
	const src = text.replace(/^\uFEFF/, "");
	for (let i = 0; i < src.length && rows.length < maxRows; i++) {
		const c = src[i];
		if (quoted) {
			if (c === '"' && src[i + 1] === '"') {
				cell += '"';
				i++;
			} else if (c === '"') quoted = false;
			else cell += c;
		} else if (c === '"' && cell === "") quoted = true;
		else if (c === ",") {
			row.push(cell);
			cell = "";
		} else if (c === "\n" || c === "\r") {
			if (c === "\r" && src[i + 1] === "\n") i++;
			row.push(cell);
			rows.push(row);
			row = [];
			cell = "";
		} else cell += c;
	}
	if ((cell || row.length) && rows.length < maxRows) rows.push([...row, cell]);
	return rows;
}

/** "3.2 KB" for a text's UTF-8 size. */
export function textSize(text: string): string {
	const bytes = new TextEncoder().encode(text).length;
	return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

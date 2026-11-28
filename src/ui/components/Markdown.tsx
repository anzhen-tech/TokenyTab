import DOMPurify from "dompurify";
import { marked } from "marked";
import { useEffect, useMemo, useRef } from "react";

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
	if (node.tagName === "A") {
		node.setAttribute("target", "_blank");
		node.setAttribute("rel", "noopener noreferrer");
	}
});

const COPY_LABEL = "复制";

/** Code blocks get a header with the language and a copy button (added after render; the HTML is sanitized). */
function decorateCode(root: HTMLElement): void {
	for (const pre of root.querySelectorAll("pre")) {
		if (pre.parentElement?.classList.contains("md-code")) continue;
		const code = pre.querySelector("code");
		const lang = code?.className.match(/language-([\w+#-]+)/)?.[1] ?? "";
		const box = document.createElement("div");
		box.className = "md-code";
		const head = document.createElement("div");
		head.className = "md-code-head";
		const name = document.createElement("span");
		name.textContent = lang || "code";
		const copy = document.createElement("button");
		copy.type = "button";
		copy.className = "md-copy";
		copy.textContent = COPY_LABEL;
		copy.addEventListener("click", () => {
			void navigator.clipboard.writeText(code?.textContent ?? pre.textContent ?? "").then(() => {
				copy.textContent = "已复制";
				setTimeout(() => (copy.textContent = COPY_LABEL), 1500);
			});
		});
		head.append(name, copy);
		pre.replaceWith(box);
		box.append(head, pre);
	}
	for (const table of root.querySelectorAll("table")) {
		if (table.parentElement?.classList.contains("md-table")) continue;
		const wrap = document.createElement("div");
		wrap.className = "md-table";
		table.replaceWith(wrap);
		wrap.append(table);
	}
}
/**
 * GFM reads a single `~` as strikethrough, which mangles ranges like "4~14°C" (common in model output).
 * Only `~~text~~` strikes through: lone tildes outside code are escaped.
 */
function escapeLoneTildes(text: string): string {
	return text
		.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/)
		.map((part, i) => (i % 2 ? part : part.replace(/(?<!~)~(?!~)/g, "\\~")))
		.join("");
}

export function Markdown({ text, className }: { text: string; className?: string }) {
	const html = useMemo(() => DOMPurify.sanitize(marked.parse(escapeLoneTildes(text), { async: false, gfm: true, breaks: true })), [text]);
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (ref.current) decorateCode(ref.current);
	}, [html]);
	return <div ref={ref} className={`md ${className ?? ""}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

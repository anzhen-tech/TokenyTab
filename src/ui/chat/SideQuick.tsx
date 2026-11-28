import { useState } from "react";
import { getActiveWebTab, readTab } from "../../shared/browser";
import { addNote } from "../../shared/features/notes";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";

const PAGE_CONTEXT_CHARS = 12000;

/** `.quick` chips above the side panel composer: act on the page the user is looking at. */
export function SideQuick({ onScreenshot }: { onScreenshot: () => Promise<void> }) {
	const { ask, toast, references, setReferences } = useShell();
	const [busy, setBusy] = useState<string>();

	const withTab = (key: string, fn: (tab: { id: number; title: string; url: string }) => Promise<void>) => async () => {
		const tab = await getActiveWebTab();
		if (!tab) return toast("当前标签页不是网页");
		setBusy(key);
		try {
			await fn(tab);
		} catch (err) {
			toast((err as Error).message);
		} finally {
			setBusy(undefined);
		}
	};

	const save = withTab("save", async (tab) => {
		const page = await readTab(tab.id);
		await addNote({ title: page.title, content: page.text, url: page.url });
		toast("已收藏到知识库");
	});

	const read = withTab("read", async (tab) => {
		const page = await readTab(tab.id, PAGE_CONTEXT_CHARS);
		const ref = { id: `page-${tab.id}`, label: page.title.slice(0, 24) || tab.url, context: `当前页面「${page.title}」${page.url}\n正文：\n${page.text}` };
		setReferences([...references.filter((r) => r.id !== ref.id), ref]);
		toast("已读取此页，可以直接提问");
	});

	return (
		<div className="quick">
			<button type="button" className="chip" onClick={() => ask("总结这个页面：用几条要点说明它讲了什么，并给出我可以采取的行动。")}>
				<Icon name="file" size="s" />
				总结此页
			</button>
			<button type="button" className="chip" disabled={busy === "save"} title="收藏到知识库（AI 自动摘要、打标签）" onClick={() => void save()}>
				<Icon name="bookmark" size="s" />
				{busy === "save" ? "收藏中…" : "收藏"}
			</button>
			<button type="button" className="chip" onClick={() => void onScreenshot()}>
				<Icon name="camera" size="s" />
				截图提问
			</button>
			<button type="button" className="chip" disabled={busy === "read"} onClick={() => void read()}>
				<Icon name="pointer" size="s" />
				{busy === "read" ? "读取中…" : "读取此页"}
			</button>
		</div>
	);
}

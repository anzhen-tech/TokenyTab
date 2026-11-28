/**
 * The web page the user was last on. From the new tab, the active tab is the new tab itself, so take
 * the most recently accessed http(s) tab instead.
 */
export async function lastWebTab(): Promise<chrome.tabs.Tab & { id: number; url: string }> {
	const tabs = await chrome.tabs.query({});
	const web = tabs
		.filter((t): t is chrome.tabs.Tab & { id: number; url: string } => t.id !== undefined && !!t.url && /^https?:/.test(t.url))
		.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
	if (!web[0]) throw new Error("没有打开的网页，先在浏览器里打开一个网站");
	return web[0];
}

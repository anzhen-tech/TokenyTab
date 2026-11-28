// Right-click menu of a site tile (导航 grid, 网站 card): open it in different ways, copy its link, hand its AI tools
// to the composer, edit / remove it where the list is editable.
import { hostname } from "../../shared/nav";
import type { SiteTool } from "../../shared/sitetools/types";
import { toolReference } from "../chat/references";
import { copyText, type MenuSection } from "../shell/ContextMenu";
import { Icon } from "../shell/Icon";
import type { Reference } from "../thread/session";

export interface SiteMenuContext {
	/** 打开 replaces this tab (the new tab board) instead of opening a new one. */
	sameTab: boolean;
	toast: (text: string) => void;
	/** Enabled AI tools for this site. */
	tools: SiteTool[];
	/** Attach references to the composer. */
	mention: (refs: Reference[]) => void;
	edit?: () => void;
	remove?: () => void;
}

export function siteMenu(site: { title: string; url: string }, ctx: SiteMenuContext): MenuSection[] {
	const { url } = site;
	const sections: MenuSection[] = [
		{
			title: `${site.title} · ${hostname(url)}`,
			link: true,
			items: [
				{ label: "打开", icon: <Icon name="globe" size="s" />, run: () => void (ctx.sameTab ? chrome.tabs.update({ url }) : chrome.tabs.create({ url })) },
				{ label: "在新标签页打开", icon: <Icon name="ext" size="s" />, run: () => void chrome.tabs.create({ url, active: false }) },
				{ label: "在新窗口打开", icon: <Icon name="monitor" size="s" />, run: () => void chrome.windows.create({ url }) },
				{ label: "复制链接", icon: <Icon name="link" size="s" />, run: () => copyText(url, ctx.toast, "已复制链接") },
			],
		},
	];
	if (ctx.tools.length) {
		const name = ctx.tools[0].site;
		sections.push({
			items: [
				{
					label: `让 AI 用 ${name}`,
					icon: <Icon name="zap" size="s" />,
					hint: ctx.tools.length > 1 ? `${ctx.tools.length} 个工具` : ctx.tools[0].action,
					run: () => {
						ctx.mention(ctx.tools.map(toolReference));
						ctx.toast(`已在输入框引用「${name}」，接着说要它做什么`);
					},
				},
			],
		});
	}
	const manage = [
		...(ctx.edit ? [{ label: "编辑", icon: <Icon name="pencil" size="s" />, run: ctx.edit }] : []),
		...(ctx.remove ? [{ label: "删除", icon: <Icon name="trash" size="s" />, danger: true, run: ctx.remove }] : []),
	];
	if (manage.length) sections.push({ items: manage });
	return sections;
}

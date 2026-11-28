// Cover images from Chinese content sites refuse hotlinking: doubanio.com answers 418 and others 403 unless the
// Referer is their own site. These rules add that Referer only to image requests made by TokenyTab's own pages
// (initiatorDomains = extension id), so the user's normal browsing is untouched.

const CDNS: [domains: string[], referer: string][] = [
	[["doubanio.com"], "https://www.douban.com/"],
	[["hdslb.com", "biliimg.com"], "https://www.bilibili.com/"],
	[["xhscdn.com", "xiaohongshu.com"], "https://www.xiaohongshu.com/"],
	[["sinaimg.cn"], "https://weibo.com/"],
	[["zhimg.com"], "https://www.zhihu.com/"],
	[["360buyimg.com"], "https://www.jd.com/"],
	[["alicdn.com"], "https://www.taobao.com/"],
	[["douyinpic.com"], "https://www.douyin.com/"],
];

/** First id of this block; dynamic rule ids are global to the extension. */
const BASE_ID = 1000;

/** Idempotent: called by the service worker and by every TokenyTab page, writes only when the rules differ. */
export async function installImageRefererRules(): Promise<void> {
	const rules: chrome.declarativeNetRequest.Rule[] = CDNS.map(([requestDomains, referer], i) => ({
		id: BASE_ID + i,
		priority: 1,
		action: {
			type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
			requestHeaders: [{ header: "referer", operation: chrome.declarativeNetRequest.HeaderOperation.SET, value: referer }],
		},
		condition: { requestDomains, initiatorDomains: [chrome.runtime.id], resourceTypes: [chrome.declarativeNetRequest.ResourceType.IMAGE] },
	}));
	const existing = await chrome.declarativeNetRequest.getDynamicRules();
	const ours = existing.filter((r) => r.id >= BASE_ID && r.id < BASE_ID + 100);
	const key = (r: chrome.declarativeNetRequest.Rule) => JSON.stringify([r.id, r.action.requestHeaders?.[0]?.value, r.condition.requestDomains, r.condition.initiatorDomains]);
	if (ours.length === rules.length && rules.every((r) => ours.some((o) => key(o) === key(r)))) return;
	await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: ours.map((r) => r.id), addRules: rules });
}

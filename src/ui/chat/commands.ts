// Built-in "/" commands. They run exactly like skills: picking one completes "/名 " in the composer, Enter sends it
// to the AI with the command's instruction attached (skillPrompt), and the AI answers with the matching tool, whose
// result card shows in the reply, plus a short note. Unlike skills they ship with the app and are not editable.
import type { Skill } from "../../shared/types";

export interface Command extends Omit<Skill, "id"> {
	/** What must follow the name; the command is not sent without it. */
	arg?: string;
}

/** Shared tail: the tool's card already lists the items, so the reply only adds what the card cannot say. */
const BRIEF = "工具结果会自动显示成卡片，不要再用 show_card 重复展示，也不要在文字里重复列表。";

export const COMMANDS: Command[] = [
	{
		name: "今日",
		description: "今天先做什么",
		instruction: `调用 list_tasks(scope="today") 查看今天的任务，结合截止日期、优先级和预计用时，用一两句话说明今天先做什么、大概要多久。${BRIEF}输入里有要求（如只看工作相关）时按要求回答。`,
	},
	{
		name: "任务",
		description: "梳理全部待办",
		instruction: `调用 list_tasks 查看全部未完成任务，用一两句话点出逾期、快到期和重要的任务。${BRIEF}输入里要求完成、筛选某些任务时照做（完成用 complete_task）。`,
	},
	{
		name: "记",
		description: "拆成任务记下来",
		arg: "要做的事",
		instruction: "把输入拆成具体可执行的任务：每条一个动作，推断优先级（1 重要紧急 / 2 一般 / 3 可延后）、预计用时和截止日期（YYYY-MM-DD，按当前时间换算「明天」「下周三」）。调用 add_tasks 一次添加，然后用一句话确认。",
	},
	{
		name: "存",
		description: "存到知识库",
		arg: "要保存的内容",
		instruction: "调用 save_note 把输入原文保存到知识库（不要改写内容），然后用一句话确认。",
	},
	{
		name: "文档",
		description: "写成文件：Markdown / 纯文本 / CSV / 网页",
		arg: "要写什么",
		instruction:
			"按输入写出完整内容，调用 create_file 生成文件：默认 Markdown；表格数据用 CSV；要求网页或排好版的页面用 HTML；用户点名格式时按用户说的。文件名用中文概括主题。生成后用一两句话说明内容要点，不要在回复里重复全文。",
	},
	{
		name: "现场",
		description: "接着打开的网站",
		instruction: '调用 show_card 展示 {"kind":"resume"}：它按浏览习惯推荐接着打开的网站。不要猜测用户在做什么，只用一句话引导。',
	},
	{
		name: "整理",
		description: "规划标签分组",
		instruction: "调用 plan_tab_groups 生成标签分组和建议关闭的方案，用一句话说明思路，等用户在卡片上确认；不要直接分组或关闭标签。",
	},
	{
		name: "标签",
		description: "看看开着的标签页",
		instruction: `调用 list_tabs 查看打开的标签页，用一两句话概括：多少个、主要在看什么、有没有重复。${BRIEF}`,
	},
	{
		name: "历史",
		description: "找回浏览过的页面",
		arg: "描述，如：上周看的 React 缓存文章",
		instruction: "调用 find_history 按输入的描述找回浏览过的页面，用一句话说明最可能是哪一个；没找到时建议换个说法。",
	},
	{
		name: "简报",
		description: "今天的资讯简报",
		instruction: `调用 get_brief 获取今天的简报，用一两句话点出最值得看的一两条。${BRIEF}`,
	},
	{
		name: "回顾",
		description: "温故知新",
		instruction: '调用 show_card 展示 {"kind":"review"}（今天该回顾的笔记），用一句话引导。',
	},
	{
		name: "专注",
		description: "开始一段专注",
		instruction: '输入里有专注目标时调用 start_focus 开始（没说时长按 25 分钟）；没有目标时调用 show_card 展示 {"kind":"focus"}，让用户自己选目标和时长。',
	},
	{
		name: "工作区",
		description: "已保存的工作区",
		instruction: `调用 list_workspaces 查看已保存的工作区，用一句话说明；输入里点名某个工作区时调用 restore_workspace 恢复它。${BRIEF}`,
	},
	{
		name: "笔记",
		description: "搜索知识库",
		instruction: `调用 search_notes 搜索知识库（输入为空时查最近的笔记），用一两句话概括找到了什么。${BRIEF}`,
	},
	{
		name: "天气",
		description: "天气怎么样",
		instruction: '输入为空时调用 show_card 展示 {"kind":"weather"}；输入里有城市或具体问题（如明天要不要带伞）时，用天气网站工具查询后回答。',
	},
];

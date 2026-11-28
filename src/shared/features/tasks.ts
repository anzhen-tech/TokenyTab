import { completeJSON } from "../ai/complete";
import { getAll, newId, put, update } from "../db";
import { today } from "../settings";
import type { Task } from "../types";

interface TaskDraft {
	title: string;
	detail?: string;
	priority?: number;
	estimateMin?: number;
	due?: string;
}

export async function addTasks(drafts: TaskDraft[]): Promise<Task[]> {
	const created: Task[] = [];
	for (const d of drafts) {
		if (!d.title?.trim()) continue;
		const task: Task = {
			id: newId(),
			title: d.title.trim(),
			detail: d.detail,
			priority: d.priority === 1 || d.priority === 3 ? d.priority : 2,
			estimateMin: d.estimateMin,
			due: d.due,
			done: false,
			createdAt: Date.now(),
		};
		await put("tasks", task);
		created.push(task);
	}
	return created;
}

/** Turn a free-form thought into concrete tasks with priority, estimate and due date. */
export async function captureTasks(text: string, signal?: AbortSignal): Promise<Task[]> {
	const { tasks } = await completeJSON<{ tasks: TaskDraft[] }>({
		signal,
		system: `你是用户的任务管家。把随手记下的想法拆成可执行的任务（动词开头，具体），估计耗时，推断截止日期。今天是 ${today()}（${new Date().toLocaleDateString("zh-CN", { weekday: "long" })}）。`,
		prompt: `输入：${text}\n\n返回 {"tasks":[{"title":"...","detail":"可省略","priority":1|2|3,"estimateMin":30,"due":"YYYY-MM-DD 可省略"}]}。priority 1=重要紧急，2=一般，3=可延后。只是一句备忘时也返回一个任务。`,
	});
	return addTasks(tasks ?? []);
}

/** Let the model pick and order today's plan from open tasks within a time budget. */
export async function planToday(budgetMin = 360, signal?: AbortSignal): Promise<Task[]> {
	const open = (await getAll("tasks")).filter((t) => !t.done);
	if (open.length === 0) return [];
	const { ids } = await completeJSON<{ ids: string[] }>({
		signal,
		system: `你帮用户安排今天（${today()}）的计划：优先截止日期近、优先级高的任务，总耗时不超过 ${budgetMin} 分钟，按建议执行顺序排列。`,
		prompt: `未完成任务：\n${open
			.map((t) => `${t.id}\tP${t.priority}\t${t.estimateMin ?? "?"}分钟\t截止:${t.due ?? "无"}\t${t.title}`)
			.join("\n")}\n\n返回 {"ids":["按顺序的任务 id"]}`,
	});
	const day = today();
	const planned: Task[] = [];
	for (const t of open) {
		const inPlan = ids.includes(t.id);
		if (inPlan || t.plannedFor === day) {
			const next = await update("tasks", t.id, (x) => ({ ...x, plannedFor: inPlan ? day : undefined }));
			if (next && inPlan) planned.push(next);
		}
	}
	return planned.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}

export async function setTaskDone(id: string, done: boolean): Promise<void> {
	await update("tasks", id, (t) => ({ ...t, done, doneAt: done ? Date.now() : undefined }));
}

/** Open tasks first (today's plan, then priority, then due date), done tasks last. */
export function sortTasks(tasks: Task[]): Task[] {
	const day = today();
	return [...tasks].sort(
		(a, b) =>
			Number(a.done) - Number(b.done) ||
			Number(b.plannedFor === day) - Number(a.plannedFor === day) ||
			a.priority - b.priority ||
			(a.due ?? "9999").localeCompare(b.due ?? "9999") ||
			b.createdAt - a.createdAt,
	);
}

export type TaskScope = "today" | "open" | "all";

/**
 * The tasks a list shows, sorted. open: unfinished, plus ones ticked off in the last 12 hours so a tick does not make
 * them vanish; today: the open tasks planned for today, else the first six open ones.
 */
export function selectTasks(all: Task[], scope: TaskScope): Task[] {
	const sorted = sortTasks(all);
	if (scope === "all") return sorted;
	const open = sorted.filter((t) => !t.done || (t.doneAt ?? 0) > Date.now() - 12 * 3600_000);
	if (scope === "open") return open;
	const day = today();
	const planned = open.filter((t) => t.plannedFor === day);
	return planned.length ? planned : open.slice(0, 6);
}

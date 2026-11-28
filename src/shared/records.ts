// AI-free record helpers shared with the service worker. The service worker must not import
// anything under shared/ai or shared/features (pi-ai lazy-loads SDKs with dynamic import(),
// which service workers forbid).
import { newId, put } from "./db";
import { loadFocus, saveFocus } from "./settings";
import type { FocusSession, Note } from "./types";

const DAY = 86400_000;

export async function createNote(input: { kind: Note["kind"]; title: string; content: string; url?: string; tags?: string[] }): Promise<Note> {
	const note: Note = {
		id: newId(),
		kind: input.kind,
		title: input.title || input.content.slice(0, 40),
		url: input.url,
		content: input.content,
		tags: input.tags ?? [],
		related: [],
		status: "pending",
		createdAt: Date.now(),
		review: { due: Date.now() + DAY, interval: 1 },
	};
	await put("notes", note);
	return note;
}

/** Close the running focus session and persist it; returns the stored session (AI review is added later). */
export async function finishFocus(): Promise<FocusSession | undefined> {
	const focus = await loadFocus();
	if (!focus.active) return undefined;
	const session: FocusSession = {
		id: newId(),
		goal: focus.goal,
		startedAt: focus.startedAt,
		endedAt: Date.now(),
		interruptions: focus.interruptions,
		visits: focus.visits,
	};
	await put("focusSessions", session);
	await saveFocus({ ...focus, active: false });
	await chrome.alarms.clear("focus-end");
	return session;
}

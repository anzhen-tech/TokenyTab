import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { Surface } from "../../shared/ai/agent";
import { get, newId, watchStores } from "../../shared/db";
import { onSettingsChange } from "../../shared/settings";
import { ChatSession, type ImageAttachment, type PendingConfirmation, type QueuedMessage, type Reference, repairTranscript, type SessionHost } from "./session";

/** A conversation whose AI is working, shown under 进行中 in 历史对话. */
export interface RunningConversation {
	id: string;
	title: string;
	/** It is waiting for the user to allow a step. */
	waiting: boolean;
}

export interface Thread {
	conversationId: string;
	/** The model-written title once the first answer is in, else the first message. */
	title: string;
	messages: AgentMessage[];
	streaming?: AgentMessage;
	pendingToolCalls: ReadonlySet<string>;
	busy: boolean;
	error?: string;
	/** The oldest unanswered tool confirmation, if any. */
	confirmation?: PendingConfirmation;
	/** Messages sent while the AI works, not delivered yet. */
	queued: QueuedMessage[];
	/** Conversations whose AI is working: the one on screen and those left running in the background. */
	running: RunningConversation[];
	/**
	 * Send a prompt. While the agent works it becomes a 插话 (`steer`), or with `followUp` waits for the answer to
	 * finish; `fresh` starts a new conversation instead, leaving a working one running in the background.
	 */
	send: (text: string, references?: Reference[], images?: ImageAttachment[], options?: { fresh?: boolean; followUp?: boolean }) => Promise<void>;
	/** Take back a queued message before the AI sees it. */
	unqueue: (id: string) => void;
	/** Record a user action so the model sees it on the next turn. */
	postEvent: (text: string) => void;
	/** Stop the run; returns the texts of queued messages it dropped, so they can go back into the composer. */
	abort: () => string[];
	newConversation: () => void;
	/** Show a conversation: a running one as it is, any other loaded from storage. */
	openConversation: (id: string) => Promise<void>;
	/** Stop and forget a conversation that is being deleted; a new one takes its place on screen. */
	discard: (id: string) => void;
}

const sameRunning = (a: RunningConversation[], b: RunningConversation[]) =>
	a.length === b.length && a.every((r, i) => r.id === b[i].id && r.title === b[i].title && r.waiting === b[i].waiting);

/**
 * The conversations of one page. One is on screen; switching away from a conversation whose AI is still working (going
 * back home, opening another, starting a new one) leaves it running in the background until it finishes. Re-renders
 * for every change of the one on screen, and for background ones only when the 进行中 list changes.
 */
class ThreadStore {
	current: ChatSession;
	running: RunningConversation[] = [];
	/** ShellProvider's: show the conversation view. */
	onReturn?: () => void;
	/** The conversation on screen plus those still working in the background. */
	private readonly live = new Map<string, ChatSession>();
	private readonly listeners = new Set<() => void>();
	private version = 0;
	private readonly host: SessionHost;

	constructor(surface: Surface) {
		this.host = { surface, changed: (s) => this.changed(s), returnTo: (s) => void this.returnTo(s) };
		this.current = this.create(newId(), [], undefined);
	}

	subscribe = (listener: () => void) => {
		this.listeners.add(listener);
		return () => void this.listeners.delete(listener);
	};

	getVersion = () => this.version;

	private emit(): void {
		this.version++;
		for (const l of this.listeners) l();
	}

	private create(id: string, messages: AgentMessage[], named: string | undefined): ChatSession {
		const session = new ChatSession(id, messages, named, this.host);
		this.live.set(id, session);
		return session;
	}

	private drop(session: ChatSession): void {
		session.dispose();
		if (this.live.get(session.id) === session) this.live.delete(session.id);
	}

	/** Recompute 进行中; re-render when it changed or `force`. */
	private refresh(force: boolean): void {
		const running = [...this.live.values()].filter((s) => s.busy).map((s) => ({ id: s.id, title: s.title, waiting: !!s.confirmation }));
		const moved = !sameRunning(running, this.running);
		if (moved) this.running = running;
		if (moved || force) this.emit();
	}

	private changed(session: ChatSession): void {
		if (this.live.get(session.id) !== session) return; // let go already
		// A background conversation that finished is saved; nothing needs it in memory any more.
		if (session !== this.current && !session.busy) this.drop(session);
		this.refresh(session === this.current);
	}

	private switchTo(next: ChatSession): void {
		const prev = this.current;
		if (prev === next) return;
		this.current = next;
		// Still working: it carries on in the background. Idle: it is saved, let it go.
		if (!prev.busy) this.drop(prev);
		this.refresh(true);
	}

	/** Bring this tab (and its window) to the front, on the conversation. */
	private async returnTo(session: ChatSession): Promise<void> {
		const tab = await chrome.tabs.getCurrent();
		if (tab?.id === undefined) return;
		if (this.live.get(session.id) === session) this.switchTo(session);
		this.onReturn?.();
		await chrome.tabs.update(tab.id, { active: true });
		await chrome.windows.update(tab.windowId, { focused: true });
	}

	newConversation = (): void => this.switchTo(this.create(newId(), [], undefined));

	openConversation = async (id: string): Promise<void> => {
		const live = this.live.get(id);
		if (live) return this.switchTo(live);
		const conv = await get("conversations", id);
		if (conv && !this.live.has(id)) this.switchTo(this.create(conv.id, repairTranscript(conv.messages as AgentMessage[]), conv.named ? conv.title : undefined));
	};

	discard = (id: string): void => {
		const session = this.live.get(id);
		if (!session) return;
		if (session === this.current) this.current = this.create(newId(), [], undefined);
		this.drop(session);
		this.refresh(true);
	};

	send: Thread["send"] = async (text, references = [], images = [], options = {}) => {
		if (!text.trim() && images.length === 0) return;
		if (options.fresh && (this.current.messages.length > 0 || this.current.busy)) this.newConversation();
		await this.current.send(text, references, images, !!options.followUp);
	};

	unqueue = (id: string): void => this.current.unqueue(id);
	postEvent = (text: string): void => void this.current.append({ role: "event", text, timestamp: Date.now() });
	abort = (): string[] => this.current.abort();

	/** Settings or website tools changed: idle conversations pick them up on their next send. */
	dropIdleAgents = (): void => {
		for (const s of this.live.values()) s.dropIdleAgent();
	};

	/** The page is unloading: stop every run. */
	stopAll = (): void => {
		for (const s of this.live.values()) s.dispose();
	};
}

/** The page's conversations (see ThreadStore), as the conversation on screen plus the 进行中 list. */
export function useThread(surface: Surface, options: { onReturn?: () => void } = {}): Thread {
	const [store] = useState(() => new ThreadStore(surface));
	store.onReturn = options.onReturn;
	useSyncExternalStore(store.subscribe, store.getVersion);

	useEffect(() => onSettingsChange(store.dropIdleAgents), [store]);
	// Enabled website tools live in the siteTools store and a kv key.
	useEffect(() => watchStores(["siteTools", "kv"], store.dropIdleAgents), [store]);
	useEffect(() => store.stopAll, [store]);

	// While the AI works in other tabs this one sits in the background; keep Chrome from discarding it mid-run.
	const working = store.running.length > 0;
	useEffect(() => {
		if (surface !== "newtab") return;
		void chrome.tabs.getCurrent().then((tab) => {
			if (tab?.id !== undefined) void chrome.tabs.update(tab.id, { autoDiscardable: !working }).catch(() => undefined);
		});
	}, [surface, working]);

	const s = store.current;
	return {
		conversationId: s.id,
		title: s.title,
		messages: s.messages,
		streaming: s.streaming,
		pendingToolCalls: s.pendingToolCalls,
		busy: s.busy,
		error: s.error,
		confirmation: s.confirmation,
		queued: s.queued,
		running: store.running,
		send: store.send,
		unqueue: store.unqueue,
		postEvent: store.postEvent,
		abort: store.abort,
		newConversation: store.newConversation,
		openConversation: store.openConversation,
		discard: store.discard,
	};
}

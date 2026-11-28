import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { Message } from "@earendil-works/pi-ai";
import { type CardSpec, describeCard } from "../cards";

/** A card shown in the thread without an AI turn (slash command, board action). */
export interface CardMessage {
	role: "card";
	id: string;
	card: CardSpec;
	timestamp: number;
}

/** Receipt of something the user did through a card (applied grouping, restored workspace…). */
export interface EventMessage {
	role: "event";
	text: string;
	timestamp: number;
}

declare module "@earendil-works/pi-agent-core" {
	interface CustomAgentMessages {
		card: CardMessage;
		event: EventMessage;
	}
}

/** Marks the context block appended to a user message for @-referenced tabs, notes and cards. */
export const CONTEXT_MARKER = "<引用>";

/**
 * Canvas messages reach the model as context notes folded into the next user turn, so providers
 * that require user/assistant alternation still receive a valid transcript.
 */
export function convertToLlm(messages: AgentMessage[]): Message[] {
	const out: Message[] = [];
	let notes: string[] = [];
	const flush = (timestamp: number) => {
		if (notes.length === 0) return;
		out.push({ role: "user", content: notes.join("\n"), timestamp });
		notes = [];
	};
	for (const m of messages) {
		switch (m.role) {
			case "card":
				notes.push(`[界面] 向用户展示了卡片：${describeCard(m.card)}`);
				break;
			case "event":
				notes.push(`[用户操作] ${m.text}`);
				break;
			case "user":
				if (notes.length) {
					const prefix = notes.join("\n");
					notes = [];
					out.push({
						...m,
						content: typeof m.content === "string" ? `${prefix}\n\n${m.content}` : [{ type: "text", text: prefix }, ...m.content],
					});
				} else out.push(m);
				break;
			default:
				flush(m.timestamp);
				out.push(m);
		}
	}
	flush(Date.now());
	return out;
}

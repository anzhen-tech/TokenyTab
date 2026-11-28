import { createContext, useContext } from "react";
import type { ToastAction, View } from "../shell/context";
import type { Reference } from "../thread/session";

/** What a card can do where it is shown. Board and thread share it; `placement` tells them apart. */
export interface Canvas {
	placement: "board" | "thread";
	send: (text: string, references?: Reference[]) => void;
	/** Record a user action in the conversation (thread cards) or just confirm it (board cards). */
	report: (text: string) => void;
	quote: (ref: Reference) => void;
	toast: (text: string, action?: ToastAction) => void;
	go: (view: View) => void;
}

export const CanvasContext = createContext<Canvas | null>(null);

export function useCanvas(): Canvas {
	const canvas = useContext(CanvasContext);
	if (!canvas) throw new Error("CanvasContext missing");
	return canvas;
}

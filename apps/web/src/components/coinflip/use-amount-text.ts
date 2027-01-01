import { useState } from "react";

/**
 * What the player typed in a window that asks for an amount. It is empty every
 * time the window opens, also when the page closed it itself after a bet: the
 * amount of the last bet must not wait there for the next press.
 */
export function useAmountText(open: boolean) {
	const [text, setText] = useState("");
	const [seenOpen, setSeenOpen] = useState(open);
	if (seenOpen !== open) {
		setSeenOpen(open);
		setText("");
	}
	return [text, setText] as const;
}

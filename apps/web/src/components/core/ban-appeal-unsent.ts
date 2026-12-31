/**
 * An appeal written while another one was already open is not sent: the player
 * has one open appeal at a time. Its text moves to the reply box of the open
 * one, so nothing they wrote is lost. Without React (unit-tested).
 */
import { readDraft } from "@/lib/form-draft";

export const EMPTY_REPLY = { message: "" };

/** Where the reply box of an appeal keeps its text (ban-appeal-reply.tsx). */
export const appealReplyKey = (number: number) =>
	`titan:ban-appeal-reply:${number}`;

/**
 * Puts `message` in the reply box of open appeal `number`, under a reply that
 * was already started there. False when the tab's storage does not take it.
 */
export function keepUnsentAppeal(
	number: number,
	message: string,
	storage: () => Pick<Storage, "getItem" | "setItem"> = () => sessionStorage
): boolean {
	const key = appealReplyKey(number);
	try {
		const kept = storage();
		const started = readDraft(kept.getItem(key), EMPTY_REPLY)?.message ?? "";
		// Sent twice before the page shows the open appeal: it is there once.
		if (!started.includes(message)) {
			const text = started.trim() ? `${started}\n\n${message}` : message;
			kept.setItem(key, JSON.stringify({ message: text }));
		}
		return true;
	} catch {
		return false;
	}
}

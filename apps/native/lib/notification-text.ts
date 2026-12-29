// How the text of a notification reads in the list. Platform-free (bun-tested).
import { markdownText } from "@hype/contracts/markdown-text";

/** `Ann replied to your comment: "…"`: what happened, then a player's words. */
const QUOTED_RE = /^([\s\S]+?):\s+(["“])([\s\S]*?)(["”]?)$/u;

/**
 * The message with the quoted post in plain words, without Markdown marks, as
 * on the website. A post that is only a picture has no words: no quote then.
 */
export function notificationMessage(message: string): string {
	const [, action, open, quote, close] = QUOTED_RE.exec(message.trim()) ?? [];
	if (action === undefined || quote === undefined) {
		return message;
	}
	const words = markdownText(quote);
	return words ? `${action}: ${open}${words}${close}` : action;
}

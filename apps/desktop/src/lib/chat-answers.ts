// Sends whose answer was lost on the way (#6208). titan.tf may have posted the
// line all the same: once it shows up in the channel, the faded copy with Retry
// goes. A line settles one send at most, and only while there are as many new
// lines as open sends of that text, so the same text sent twice stays twice.
import type { ChatMessage } from "@hype/contracts/chat";

import { laterId } from "./chat";
import type { FailedMessage } from "./chat-store";
import { failedMessages, failedSnapshot } from "./chat-store";

interface Send {
	channel: string;
	key: string;
	/** An answer was lost: the line may be there. */
	lost: boolean;
	/** The request is on its way. */
	out: boolean;
	/** The newest line of the channel when it was first sent. */
	since: string;
	text: string;
}

/** Sends without an answer, oldest first, by Idempotency-Key. */
const sends = new Map<string, Send>();
/** The newest line seen, by channel. */
const newest = new Map<string, string>();
/** The player's new lines that may belong to one of `sends`, by id. */
const arrived = new Map<string, { channel: string; item: ChatMessage }>();
/** Lines known to belong to a send, while others wait. */
const taken = new Set<string>();

/** Codes (src-tauri/src/error.rs) after which the line may still be posted. */
const LOST_CODE = /^(?:NETWORK|OFFLINE|JSON|HTTP_5\d\d)$/u;

/** Whether a failed send may have reached titan.tf. */
export function isAnswerLost(error: unknown): boolean {
	const code =
		error && typeof error === "object" && "code" in error ? error.code : null;
	return typeof code === "string" && LOST_CODE.test(code);
}

const sinceOf = (channel: string) => newest.get(channel) ?? "";

function noteNewest(channel: string, id: string) {
	newest.set(channel, laterId(sinceOf(channel), id) ?? id);
}

/** The line `send` became, when there is no doubt about it. */
function lineOf(send: Send): ChatMessage | null {
	const lines = [...arrived.values()]
		.filter(
			({ channel, item }) =>
				channel === send.channel &&
				item.message === send.text &&
				item.id > send.since
		)
		.map(({ item }) => item)
		.sort((a, b) => (a.id < b.id ? -1 : 1));
	const rivals = [...sends.values()].filter(
		(other) =>
			other.channel === send.channel &&
			other.text === send.text &&
			lines.some((line) => line.id > other.since)
	);
	return lines.length >= rivals.length ? (lines[0] ?? null) : null;
}

/** Matches lost sends with lines; returns the lines by the key of their send. */
function settle(): ReadonlyMap<string, ChatMessage> {
	const settled = new Map<string, ChatMessage>();
	const failed = failedSnapshot();
	const waiting = [...sends.values()].filter((send) => !send.out);
	// Gone from the thread, such as after signing out.
	const gone = waiting.filter(
		({ channel, key }) => !failed[channel]?.some((line) => line.key === key)
	);
	for (const { key } of gone) {
		sends.delete(key);
	}
	for (const send of waiting) {
		const line = sends.has(send.key) ? lineOf(send) : null;
		if (line) {
			settled.set(send.key, line);
			sends.delete(send.key);
			arrived.delete(line.id);
			taken.add(line.id);
			failedMessages.remove(send.channel, send.key);
		}
	}
	if (sends.size === 0) {
		arrived.clear();
		taken.clear();
	}
	return settled;
}

/** Lines that came into `channel`: new ones, or those it opened with. */
export function linesShown(channel: string, items: readonly ChatMessage[]) {
	const texts = new Set(
		[...sends.values()]
			.filter((send) => send.channel === channel)
			.map((send) => send.text)
	);
	for (const item of items) {
		// Lines typed in TF2 are no answer to a send from here.
		const own = item.mine && item.web && texts.has(item.message);
		if (own && !taken.has(item.id)) {
			arrived.set(item.id, { channel, item });
		}
		noteNewest(channel, item.id);
	}
	settle();
}

/** A line goes out, for the first time or with Retry. */
export function sendStarted(channel: string, { key, message }: FailedMessage) {
	const before = sends.get(key);
	sends.set(key, {
		channel,
		key,
		lost: before?.lost ?? false,
		out: true,
		since: before?.since ?? sinceOf(channel),
		text: message,
	});
}

/** The answer came: `id` is the line of this send and of no other. */
export function sendAnswered(channel: string, key: string, id: string) {
	sends.delete(key);
	arrived.delete(id);
	taken.add(id);
	noteNewest(channel, id);
	settle();
}

/**
 * The send failed; call it once the line is among the failed ones. Returns the
 * line when it is in the channel already.
 */
export function sendFailed(key: string, error: unknown): ChatMessage | null {
	const send = sends.get(key);
	if (!send) {
		return null;
	}
	send.out = false;
	send.lost ||= isAnswerLost(error);
	if (!send.lost) {
		sends.delete(key);
	}
	return settle().get(key) ?? null;
}

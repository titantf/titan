// Bells for players who have the conversation open (#6669). Whoever read it
// this lately gets none at once: the message is on their screen already, and a
// bell also goes to phones. But they may have just walked away, so a few
// seconds later the server looks again and rings when it is still unread.
// Private messages, groups and guild chats share this. Looks still waiting when
// the API restarts are lost.
import { AsyncLocalStorage } from "node:async_hooks";

import { ENV } from "../../env.server";
import { logEvent } from "../../lib/request-log";

/** A player who read the conversation this lately has it open. */
const READING_MS = 60_000;
/** An open page marks a new message as read well within this time. */
const LOOK_AGAIN_MS = 5000;

type Look = () => Promise<void>;

/**
 * The async context of the start of the API. A timer keeps the context it was
 * made in, and a look must not join the request, the Idempotency-Key or the
 * transaction of the send.
 */
const outside = AsyncLocalStorage.snapshot();

const waiting = new Set<Look>();

/** Whether a conversation read at `readAt` still counts as open. */
export const readLately = (
	readAt: Date | null | undefined,
	now = Date.now()
): boolean => Boolean(readAt) && now - Number(readAt) < READING_MS;

/** Takes `look` from the waiting ones and runs it. It never throws. */
async function run(look: Look): Promise<void> {
	if (!waiting.delete(look)) {
		return;
	}
	try {
		await look();
	} catch (error) {
		logEvent("warn", { action: "social.late_bell_failed" }, error);
	}
}

/**
 * Runs `look` in a few seconds and returns at once. Call it after the message
 * is saved, never in its transaction, which may run twice.
 */
export function lookLater(look: Look): void {
	waiting.add(look);
	// Tests run the waiting looks themselves, with `runLateBells`.
	if (ENV.NODE_ENV !== "test") {
		outside(() => {
			setTimeout(() => run(look), LOOK_AGAIN_MS).unref?.();
		});
	}
}

/** For tests: runs every waiting look now, in the order they were asked. */
export async function runLateBells(): Promise<void> {
	for (const look of [...waiting]) {
		// biome-ignore lint/performance/noAwaitInLoops: as the timers would, in order
		await outside(() => run(look));
	}
}

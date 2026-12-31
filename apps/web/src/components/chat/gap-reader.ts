// Reads the lines a channel missed (the page was away, the stream could not
// replay them), page after page, oldest first. Live lines go on moving the
// channel's cursor past what is missing, so the reader itself keeps the place
// where a read stopped, and tries again until everything is in.
import type { MessagesResponse } from "@hype/contracts/chat";

import { ApiError, attemptFinished } from "@/lib/api-client";

/**
 * Pages (of 50) one read follows. A gap longer than this is read on by the
 * next one.
 */
export const CATCH_UP_MAX_PAGES = 20;

const FIRST_RETRY_MS = 5000;
const LONGEST_RETRY_MS = 60_000;

/** The wait before try `tries` + 1: 5 s, 10 s, 20 s, 40 s, then a minute. */
export const gapRetryDelay = (tries: number, error?: unknown): number =>
	Math.max(
		Math.min(FIRST_RETRY_MS * 2 ** tries, LONGEST_RETRY_MS),
		error instanceof ApiError ? (error.retryAfterMs ?? 0) : 0
	);

/** Where a read starts: the lines after these are missing. */
export interface GapPlace {
	after: string | null;
	eventsAfter: string | null;
}

/** Runs `work` after `ms`; the answer calls it off. */
export type Later = (work: () => void, ms: number) => () => void;

export const later: Later = (work, ms) => {
	const timer = setTimeout(work, ms);
	return () => clearTimeout(timer);
};

export interface GapReader {
	/** Reads the gap and, when that fails, again later. Never throws. */
	catchUp: () => Promise<void>;
	/** The channel is on the page; the answer ends the tries. */
	open: () => () => void;
	/** Reads the gap once; a second call joins the first. Throws its error. */
	readGap: () => Promise<void>;
}

export function createGapReader({
	apply,
	newest,
	read,
	wait = later,
}: {
	apply: (data: MessagesResponse) => void;
	/** Where a new gap starts; null until the channel is loaded. */
	newest: () => GapPlace | null;
	read: (from: GapPlace) => Promise<MessagesResponse>;
	wait?: Later;
}): GapReader {
	let shown = false;
	let running: Promise<void> | null = null;
	/** The first place not read yet, in the read that runs or ran last. */
	let at: GapPlace | null = null;
	/** The start of a gap that a catch-up could not finish. */
	let missing: GapPlace | null = null;
	let tries = 0;
	let callOff: (() => void) | null = null;

	const readPages = async (): Promise<void> => {
		at = missing ?? newest();
		for (let page = 0; at && page < CATCH_UP_MAX_PAGES; page += 1) {
			const from: GapPlace = at;
			// biome-ignore lint/performance/noAwaitInLoops: each page starts where the last ended
			const data = await read(from);
			apply(data);
			const { after, eventsAfter } = data.cursor;
			at =
				data.hasMore && after && after !== from.after
					? { after, eventsAfter: eventsAfter ?? from.eventsAfter }
					: null;
			missing &&= at;
		}
	};

	const readGap = (): Promise<void> => {
		running ??= readPages().finally(() => {
			running = null;
		});
		return running;
	};

	const stopWaiting = () => {
		callOff?.();
		callOff = null;
	};

	const catchUp = async (): Promise<void> => {
		stopWaiting();
		let failure: unknown;
		try {
			await readGap();
		} catch (error) {
			failure = error;
		}
		// Read to the end, or refused for good (signed out, no such channel).
		if (!at || (failure !== undefined && attemptFinished(failure))) {
			missing = null;
			tries = 0;
			return;
		}
		missing = at;
		if (callOff || !shown) {
			return;
		}
		callOff = wait(
			() => {
				callOff = null;
				catchUp().catch(() => undefined);
			},
			gapRetryDelay(tries, failure)
		);
		tries += 1;
	};

	return {
		catchUp,
		open: () => {
			shown = true;
			return () => {
				shown = false;
				stopWaiting();
			};
		},
		readGap,
	};
}

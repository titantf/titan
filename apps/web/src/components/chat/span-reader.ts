// Reads the loaded part of a channel again, for what the live updates could not
// tell: lines deleted while they were away (#6238), and lines of a player who
// is no longer blocked.
import type { MessagesResponse } from "@hype/contracts/chat";

import { laterId } from "@/components/chat/chat-stream";
import { goneLines, idBefore } from "@/components/chat/loaded-lines";
import { attemptFinished } from "@/lib/api-client";
import {
	CATCH_UP_MAX_PAGES,
	gapRetryDelay,
	type Later,
	later,
} from "./gap-reader";

/** One page of the loaded part; `gone`: lines on screen it no longer has. */
export type SpanPage = MessagesResponse & { gone: ReadonlySet<string> };

export interface SpanReader {
	/** The channel is on the page; the answer ends the tries. */
	open: () => () => void;
	/**
	 * Reads the loaded part and, when that fails, again later. A newer call
	 * takes over from one that runs. Never throws.
	 */
	reread: () => Promise<void>;
}

export function createSpanReader({
	apply,
	oldest,
	read,
	shown,
	wait = later,
}: {
	apply: (page: SpanPage) => void;
	/** The first loaded line; null while there is none. */
	oldest: () => string | null;
	read: (after: string) => Promise<MessagesResponse>;
	/** The ids on screen now, oldest first. */
	shown: () => readonly string[];
	wait?: Later;
}): SpanReader {
	let mounted = false;
	/** Counts the reads: only the newest one goes on. */
	let latest = 0;
	let callOff: (() => void) | null = null;

	const readPages = async (current: () => boolean): Promise<void> => {
		const start = oldest();
		if (start === null) {
			return;
		}
		const newest = shown().reduce<string>(laterId, start);
		let after = idBefore(start);
		for (let page = 0; page < CATCH_UP_MAX_PAGES; page += 1) {
			const before = shown();
			// biome-ignore lint/performance/noAwaitInLoops: each page starts where the last ended
			const data = await read(after);
			if (!current()) {
				return;
			}
			apply({ ...data, gone: goneLines(before, after, data) });
			const next = data.cursor.after;
			// What comes after the newest line is read elsewhere (gap-reader.ts).
			if (!(data.hasMore && next) || next === after || next >= newest) {
				return;
			}
			after = next;
		}
	};

	const attempt = async (mine: number, tries: number): Promise<void> => {
		const current = () => mounted && mine === latest;
		try {
			await readPages(current);
		} catch (error) {
			// Refused for good: signed out, no such channel.
			if (!current() || attemptFinished(error)) {
				return;
			}
			callOff = wait(
				() => {
					callOff = null;
					attempt(mine, tries + 1).catch(() => undefined);
				},
				gapRetryDelay(tries, error)
			);
		}
	};

	const stop = () => {
		latest += 1;
		callOff?.();
		callOff = null;
	};

	return {
		open: () => {
			mounted = true;
			return () => {
				mounted = false;
				stop();
			};
		},
		reread: () => {
			stop();
			return attempt(latest, 0);
		},
	};
}

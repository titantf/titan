import { describe, expect, test } from "bun:test";
import type { MessagesResponse } from "@hype/contracts/chat";

import { ApiError } from "@/lib/api-client";

import {
	CATCH_UP_MAX_PAGES,
	createGapReader,
	type GapPlace,
	gapRetryDelay,
} from "./gap-reader";

const page = (after: string | null, hasMore = false): MessagesResponse => ({
	cursor: { after, before: null, eventsAfter: null },
	emotes: {},
	events: [],
	hasMore,
	items: [],
});

/** A channel whose newest line is `cursor.after`; reads give `answers`. */
function channel(...answers: (Error | MessagesResponse)[]) {
	const cursor: GapPlace = { after: "a", eventsAfter: "t1" };
	const asked: (string | null)[] = [];
	const applied: MessagesResponse[] = [];
	const waits: number[] = [];
	let next: (() => void) | null = null;
	const reader = createGapReader({
		apply: (data) => applied.push(data),
		newest: () => ({ ...cursor }),
		read: ({ after }) => {
			asked.push(after);
			const answer = answers.shift() ?? page(null);
			return answer instanceof Error
				? Promise.reject(answer)
				: Promise.resolve(answer);
		},
		wait: (work, ms) => {
			waits.push(ms);
			next = work;
			return () => {
				next = null;
			};
		},
	});
	return {
		applied,
		asked,
		close: reader.open(),
		cursor,
		reader,
		/** The planned try runs. */
		retry: async () => {
			const work = next;
			next = null;
			work?.();
			await new Promise((resolve) => setTimeout(resolve, 0));
		},
		waiting: () => next !== null,
		waits,
	};
}

const lost = () => new TypeError("Failed to fetch");
const refused = (status: number, code: string) =>
	new ApiError(status, code, "No");

describe("the lines missed while the stream was away", () => {
	test("a failed read is tried again from the same place, whatever arrived since", async () => {
		const chat = channel(refused(503, "HTTP_503"), lost(), page("c"));
		await chat.reader.catchUp();
		expect(chat.waits).toEqual([gapRetryDelay(0)]);
		// A live line moves the channel's cursor past the gap.
		chat.cursor.after = "z";
		await chat.retry();
		await chat.retry();
		expect(chat.asked).toEqual(["a", "a", "a"]);
		expect(chat.applied).toHaveLength(1);
		expect(chat.waiting()).toBe(false);
		// All read: the next gap starts at the newest line again.
		await chat.reader.catchUp();
		expect(chat.asked.at(-1)).toBe("z");
	});

	test("goes on from the page that failed", async () => {
		const chat = channel(page("b", true), lost(), page("c"));
		await chat.reader.catchUp();
		chat.cursor.after = "z";
		await chat.retry();
		expect(chat.asked).toEqual(["a", "b", "b"]);
	});

	test("a gap longer than one read is read on", async () => {
		const pages = Array.from({ length: CATCH_UP_MAX_PAGES }, (_, i) =>
			page(`p${i}`, true)
		);
		const chat = channel(...pages, page("end"));
		await chat.reader.catchUp();
		chat.cursor.after = "z";
		expect(chat.waiting()).toBe(true);
		await chat.retry();
		expect(chat.asked.at(-1)).toBe(`p${CATCH_UP_MAX_PAGES - 1}`);
		expect(chat.waiting()).toBe(false);
	});

	test("two at once are one read and one retry", async () => {
		const chat = channel(lost());
		await Promise.all([chat.reader.catchUp(), chat.reader.catchUp()]);
		expect(chat.asked).toHaveLength(1);
		expect(chat.waits).toHaveLength(1);
	});

	test("no more tries after a refusal or on a closed channel", async () => {
		const gone = channel(refused(403, "FORBIDDEN"));
		await gone.reader.catchUp();
		expect(gone.waiting()).toBe(false);

		const closed = channel(lost(), lost());
		await closed.reader.catchUp();
		closed.close();
		expect(closed.waiting()).toBe(false);
		await closed.reader.catchUp();
		expect(closed.waiting()).toBe(false);
	});
});

test("the poll gets the error and finishes a gap that was left", async () => {
	const chat = channel(lost(), lost(), page("c"), page("d"));
	await chat.reader.catchUp();
	chat.cursor.after = "z";
	await expect(chat.reader.readGap()).rejects.toThrow("Failed to fetch");
	await chat.reader.readGap();
	await chat.reader.readGap();
	expect(chat.asked).toEqual(["a", "a", "a", "z"]);
});

test("waits longer each time, and as long as the server asks", () => {
	expect([0, 1, 2, 3, 4, 9].map((tries) => gapRetryDelay(tries))).toEqual([
		5000, 10_000, 20_000, 40_000, 60_000, 60_000,
	]);
	const busy = new ApiError(429, "RATE_LIMITED", "Wait", undefined, "id", 9000);
	expect(gapRetryDelay(0, busy)).toBe(9000);
});

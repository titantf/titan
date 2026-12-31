import { describe, expect, test } from "bun:test";
import type { MessagesResponse } from "@hype/contracts/chat";

import { ApiError } from "@/lib/api-client";

import { gapRetryDelay } from "./gap-reader";
import { createSpanReader } from "./span-reader";

const PAGE = 2;
const id = (n: number) => n.toString(16).padStart(24, "0");
const ids = (...list: number[]) => list.map(id);

/** What the API answers of `there`, a page of two at a time. */
function page(there: readonly string[], after: string): MessagesResponse {
	const rest = there.filter((lineId) => lineId > after);
	const items = rest.slice(0, PAGE);
	return {
		cursor: { after: items.at(-1) ?? after, before: null, eventsAfter: null },
		emotes: {},
		events: [],
		hasMore: rest.length > PAGE,
		items: items.map((lineId) => ({ id: lineId })),
	} as unknown as MessagesResponse;
}

/** A page that shows `shown` of a channel that has `there`. */
function channel(shown: string[], there: string[]) {
	const gone: string[] = [];
	const asked: string[] = [];
	const waits: number[] = [];
	const failures: Error[] = [];
	const during: (() => void)[] = [];
	let next: (() => void) | null = null;
	const reader = createSpanReader({
		apply: (data) => gone.push(...data.gone),
		oldest: () => shown[0] ?? null,
		read: (after) => {
			asked.push(after);
			const failure = failures.shift();
			const answer = page(there, after);
			during.shift()?.();
			return failure ? Promise.reject(failure) : Promise.resolve(answer);
		},
		shown: () => [...shown],
		wait: (work, ms) => {
			waits.push(ms);
			next = work;
			return () => {
				next = null;
			};
		},
	});
	return {
		asked,
		close: reader.open(),
		during,
		failures,
		gone,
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

describe("the loaded lines read again", () => {
	test("finds deleted lines: the oldest, the newest and between", async () => {
		const chat = channel(ids(1, 2, 3, 4, 5, 6), ids(2, 3, 5));
		await chat.reader.reread();
		expect(chat.gone).toEqual(ids(1, 4, 6));
	});

	test("says nothing when all are there, and stops at the newest shown", async () => {
		const chat = channel(ids(1, 2), ids(1, 2, 3, 4, 5));
		await chat.reader.reread();
		expect(chat.gone).toEqual([]);
		expect(chat.asked).toEqual([id(0)]);
	});

	test("finds them all when the channel was cleared", async () => {
		const chat = channel(ids(1, 2, 3), []);
		await chat.reader.reread();
		expect(chat.gone).toEqual(ids(1, 2, 3));
	});

	test("a line that comes in while a page is read is not gone", async () => {
		const shown = ids(1, 2);
		const chat = channel(shown, ids(1, 2));
		chat.during.push(() => shown.push(id(3)));
		await chat.reader.reread();
		expect(chat.gone).toEqual([]);
	});

	test("reads nothing in an empty channel", async () => {
		const chat = channel([], []);
		await chat.reader.reread();
		expect(chat.asked).toEqual([]);
	});

	test("a failed read is tried again until it is through", async () => {
		const chat = channel(ids(1, 2), ids(2));
		chat.failures.push(lost(), lost());
		await chat.reader.reread();
		await chat.retry();
		expect(chat.waits).toEqual([gapRetryDelay(0), gapRetryDelay(1)]);
		await chat.retry();
		expect(chat.gone).toEqual([id(1)]);
		expect(chat.waiting()).toBe(false);
	});

	test("a newer read takes over and starts at the oldest line", async () => {
		const there = ids(1, 2, 3, 4);
		const chat = channel(ids(1, 2, 3, 4), there);
		const first = chat.reader.reread();
		there.shift();
		await Promise.all([first, chat.reader.reread()]);
		expect(chat.gone).toEqual([id(1)]);
		expect(chat.asked.slice(0, 2)).toEqual([id(0), id(0)]);
	});

	test("no more tries after a refusal or on a closed channel", async () => {
		const refused = channel(ids(1), []);
		refused.failures.push(new ApiError(403, "FORBIDDEN", "No"));
		await refused.reader.reread();
		expect(refused.waiting()).toBe(false);

		const closed = channel(ids(1), []);
		closed.failures.push(lost());
		await closed.reader.reread();
		closed.close();
		expect(closed.waiting()).toBe(false);
	});
});

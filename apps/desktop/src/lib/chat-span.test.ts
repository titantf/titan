import { describe, expect, test } from "bun:test";
import type { MessagesResponse } from "@hype/contracts/chat";

import { readSpan } from "./chat-span";

const PAGE = 2;

/** What the API answers of `there`, a page of two at a time. */
function page(there: string[], after: string): MessagesResponse {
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

const id = (n: number) => n.toString(16).padStart(24, "0");
const ids = (...list: number[]) => list.map(id);

/** Reads `shown` again from a channel that has `there`. */
async function reread(shown: string[], there: string[]) {
	const gone: string[] = [];
	const asked: string[] = [];
	await readSpan({
		apply: (data) => gone.push(...data.gone),
		oldest: shown[0] ?? "",
		read: (after) => {
			asked.push(after);
			return Promise.resolve(page(there, after));
		},
		shown: () => shown,
		stopped: () => false,
	});
	return { asked, gone };
}

describe("reading the loaded lines again", () => {
	test("finds deleted lines: the oldest, the newest and between", async () => {
		const { gone } = await reread(ids(1, 2, 3, 4, 5, 6), ids(2, 3, 5));
		expect(gone).toEqual(ids(1, 4, 6));
	});

	test("says nothing when all are there, and stops at the newest shown", async () => {
		const { asked, gone } = await reread(ids(1, 2), ids(1, 2, 3, 4, 5));
		expect(gone).toEqual([]);
		expect(asked).toEqual([id(0)]);
	});

	test("finds them all when the channel was cleared", async () => {
		expect((await reread(ids(1, 2, 3), [])).gone).toEqual(ids(1, 2, 3));
	});

	test("a line that comes in while a page is read is not gone", async () => {
		const shown = ids(1, 2);
		const gone: string[] = [];
		await readSpan({
			apply: (data) => gone.push(...data.gone),
			oldest: id(1),
			read: (after) => {
				const answer = page(ids(1, 2), after);
				shown.push(id(3));
				return Promise.resolve(answer);
			},
			shown: () => [...shown],
			stopped: () => false,
		});
		expect(gone).toEqual([]);
	});
});

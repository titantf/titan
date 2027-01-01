/// <reference types="bun" />
// A read of the table from before a bet came in after it and took the bet off
// the page again (#4599).
import { describe, expect, test } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";

import { putView } from "./put-view";

const KEY = ["casino", "a-game", "table"];

/** A page that shows the table; each read waits until the test answers it. */
function openTable() {
	const client = new QueryClient();
	const answers: ((view: string) => void)[] = [];
	const observer = new QueryObserver<string>(client, {
		queryFn: () =>
			new Promise<string>((resolve) => {
				answers.push(resolve);
			}),
		queryKey: KEY,
		retry: false,
	});
	const leave = observer.subscribe(() => undefined);
	return {
		answer: async (read: number, view: string) => {
			answers[read]?.(view);
			await new Promise((resolve) => setTimeout(resolve, 5));
		},
		client,
		close: () => {
			leave();
			client.clear();
		},
		reads: () => answers.length,
		shown: () => client.getQueryData<string>(KEY),
	};
}

describe("the answer of a bet on the table", () => {
	test("a read from before the bet does not take it away", async () => {
		const table = openTable();
		await table.answer(0, "no bet");
		table.client.invalidateQueries({ queryKey: KEY });
		expect(table.reads()).toBe(2);

		putView(table.client, KEY, "my bet");
		expect(table.shown()).toBe("my bet");
		await table.answer(1, "no bet");
		expect(table.shown()).toBe("my bet");

		// Asked anew: what that read would have brought is not lost.
		expect(table.reads()).toBe(3);
		await table.answer(2, "my bet and another one");
		expect(table.shown()).toBe("my bet and another one");
		table.close();
	});

	test("with no read on its way nothing more is asked", async () => {
		const table = openTable();
		await table.answer(0, "no bet");
		putView(table.client, KEY, "my bet");
		expect(table.shown()).toBe("my bet");
		expect(table.reads()).toBe(1);
		table.close();
	});

	test("the answer of the first try does not turn the clock back", () => {
		const client = new QueryClient();
		const shown = { now: "2026-07-01T12:00:20.000Z", round: 8 };
		client.setQueryData(KEY, shown);
		putView(client, KEY, { now: "2026-07-01T12:00:05.000Z", round: 7 });
		expect(client.getQueryData<typeof shown>(KEY)).toEqual(shown);
		expect(client.getQueryState(KEY)?.isInvalidated).toBe(true);

		const newer = { now: "2026-07-01T12:00:21.000Z", round: 8 };
		putView(client, KEY, newer);
		expect(client.getQueryData<typeof shown>(KEY)).toEqual(newer);
		client.clear();
	});
});

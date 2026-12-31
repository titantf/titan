/// <reference types="bun" />
// A ticket closed on its page still showed as open in the list it was opened
// from (#6200).
import { describe, expect, test } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";

import {
	MY_TICKETS_KEY,
	STAFF_TICKETS_KEY,
	ticketChanged,
} from "./ticket-lists";

/** As `useEndless` names a list: its filters and page after the key. */
const listKey = (key: readonly string[]) => [...key, "endless", { q: "" }, 1];

/** Back on the list seconds later: is it read again? */
async function readsAgain(client: QueryClient, queryKey: readonly unknown[]) {
	let read = false;
	const stop = new QueryObserver(client, {
		queryFn: () => {
			read = true;
			return "closed";
		},
		queryKey,
		// As the site's query client has it.
		staleTime: 15_000,
	}).subscribe(() => undefined);
	await new Promise((resolve) => setTimeout(resolve, 0));
	stop();
	return read;
}

describe("the ticket lists after a reply or a close", () => {
	for (const key of [MY_TICKETS_KEY, STAFF_TICKETS_KEY]) {
		test(`${key.join("/")} is read again when it shows next`, async () => {
			const client = new QueryClient();
			client.setQueryData(listKey(key), "open");
			expect(await readsAgain(client, listKey(key))).toBe(false);
			ticketChanged(client);
			expect(await readsAgain(client, listKey(key))).toBe(true);
			client.clear();
		});
	}

	test("the page's own data too, and nothing else", async () => {
		const client = new QueryClient();
		client.setQueryData(["admin", "reports", "list"], "open");
		client.setQueryData(["support", "ticket-assignees"], "staff");
		ticketChanged(client, ["admin", "reports"]);
		expect(await readsAgain(client, ["admin", "reports", "list"])).toBe(true);
		expect(await readsAgain(client, ["support", "ticket-assignees"])).toBe(
			false
		);
		client.clear();
	});
});

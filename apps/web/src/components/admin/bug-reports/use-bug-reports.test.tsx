/// <reference types="bun" />
// Closing or deleting a report, or moving a card of the staff board, also
// changes the counts in the menu: they are read again at once.
import { afterEach, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { STAFF_QUEUES_KEY } from "@/components/admin/admin-sidebar";

import { useReportWrite } from "./use-bug-reports";

const realFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = realFetch;
});

test("a saved report reads its list and the menu counts again", async () => {
	const client = new QueryClient();
	const list = ["admin", "reports", "list"];
	client.setQueryData(list, {});
	client.setQueryData(STAFF_QUEUES_KEY, {});
	const sent: number[] = [];
	const got: ReturnType<typeof useReportWrite<number, string>>[] = [];
	const Page = () => {
		got.push(
			useReportWrite(
				["admin", "reports"],
				(number: number) => {
					sent.push(number);
					return Promise.resolve("ok");
				},
				() => undefined
			)
		);
		return null;
	};
	renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<Page />
		</QueryClientProvider>
	);
	await got[0]?.mutateAsync(12);
	expect(sent).toEqual([12]);
	expect(client.getQueryState(list)?.isInvalidated).toBe(true);
	expect(client.getQueryState(STAFF_QUEUES_KEY)?.isInvalidated).toBe(true);
});

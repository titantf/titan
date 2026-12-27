/// <reference types="bun" />
// A trade that ended while its page was open: the refused press reads the
// lists again, so the row stops showing it as open (#2964).
import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { toast } from "@/lib/toast";

import { SAMPLE_TRADE } from "./outpost-sample";
import { useTradeActions } from "./use-trade-actions";
import { tradeKey } from "./use-trades";

const realFetch = globalThis.fetch;
const failed = spyOn(toast, "error");

afterEach(() => {
	globalThis.fetch = realFetch;
	failed.mockClear();
});

afterAll(() => {
	failed.mockRestore();
});

/** The actions of one open trade, and the cache its page reads from. */
function openTrade() {
	const client = new QueryClient();
	const key = tradeKey(SAMPLE_TRADE.id);
	client.setQueryData(key, SAMPLE_TRADE);
	const got: ReturnType<typeof useTradeActions>[] = [];
	const Page = () => {
		got.push(useTradeActions(SAMPLE_TRADE));
		return null;
	};
	renderToStaticMarkup(
		createElement(QueryClientProvider, { client }, createElement(Page))
	);
	return {
		actions: got[0] as ReturnType<typeof useTradeActions>,
		client,
		stale: () => client.getQueryState(key)?.isInvalidated,
	};
}

/**
 * Once the save has ended, its answer included. Its own state says so: before
 * it starts, `isMutating()` is 0 too.
 */
const settled = (client: QueryClient) =>
	new Promise<void>((resolve) => {
		const stop = client.getMutationCache().subscribe(({ mutation }) => {
			const status = mutation?.state.status;
			if (status === "error" || status === "success") {
				stop();
				resolve();
			}
		});
	});

const refuse = (() =>
	Promise.resolve(
		Response.json(
			{ error: { code: "POST_CLOSED", message: "Closed" } },
			{ status: 409 }
		)
	)) as unknown as typeof fetch;

describe("a trade that ended while its page was open", () => {
	test("a refused bump says so and reads the trade again", async () => {
		const { actions, client, stale } = openTrade();
		globalThis.fetch = refuse;
		const ended = settled(client);
		actions.bump.mutate();
		await ended;
		expect(failed).toHaveBeenCalledWith("This trade is closed.");
		expect(stale()).toBe(true);
	});

	test("so does a refused close", async () => {
		const { actions, client, stale } = openTrade();
		globalThis.fetch = refuse;
		const ended = settled(client);
		actions.close.mutate({});
		await ended;
		expect(failed).toHaveBeenCalledWith("This trade is closed.");
		expect(stale()).toBe(true);
	});
});

/// <reference types="bun" />
// The hub is read every minute and on focus. A read that began before a press
// must not put the contract back on the board.
import { afterEach, describe, expect, test } from "bun:test";
import type { ContractsHub } from "@hype/contracts/contracts-hub";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { CONTRACTS_HUB_KEY } from "@/lib/live/query-keys";

import { sampleHub } from "./sample-hub";
import type { HubActions } from "./types";
import { useHubActions } from "./use-hub-actions";

const realFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = realFetch;
});

const before = sampleHub(Date.UTC(2026, 10, 30), "busy");

const answerWith = (body: unknown, status = 200) => {
	globalThis.fetch = (() =>
		Promise.resolve(
			Response.json(body, { status })
		)) as unknown as typeof fetch;
};

/** The page's actions, with the hub `before` on screen. */
function drawn() {
	const client = new QueryClient();
	client.setQueryData(CONTRACTS_HUB_KEY, before);
	const got: HubActions[] = [];
	const Page = () => {
		got.push(useHubActions(before));
		return null;
	};
	renderToStaticMarkup(
		createElement(QueryClientProvider, { client }, createElement(Page))
	);
	return { actions: got[0], client };
}

test("a read from before the press does not undo it", async () => {
	answerWith({ hub: { ...before, contracts: [] }, name: "A job" });
	const { actions, client } = drawn();

	const slow = Promise.withResolvers<ContractsHub>();
	const read = client
		.fetchQuery({ queryFn: () => slow.promise, queryKey: CONTRACTS_HUB_KEY })
		.catch(() => undefined);
	expect(await actions?.onTake("a")).toBeNull();
	slow.resolve(before);
	await read;
	expect(
		client.getQueryData<ContractsHub>(CONTRACTS_HUB_KEY)?.contracts
	).toEqual([]);
});

// The report's window closes on an answer that went through and keeps the text
// on one that did not (#7090).
describe("a report tells its window how it went", () => {
	const REPORT = { message: "Map and class", reason: "no-count" };
	const sent = (actions: HubActions | undefined) =>
		Promise.resolve(actions?.onReport("a", REPORT)).then(
			() => "sent",
			() => "refused"
		);

	test("taken by the server", async () => {
		answerWith({ hub: before });
		expect(await sent(drawn().actions)).toBe("sent");
	});

	test("refused by the server", async () => {
		answerWith({ error: { code: "NOT_FOUND", message: "Not yours" } }, 404);
		expect(await sent(drawn().actions)).toBe("refused");
	});
});

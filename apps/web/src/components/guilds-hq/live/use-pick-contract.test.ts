/// <reference types="bun" />
// A contract an officer just picked has its button at once: the card reads it
// from the contracts hub, which is read again after the pick.
import { afterEach, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { CONTRACTS_HUB_KEY } from "@/lib/live/query-keys";

import { usePickContract } from "./use-pick-contract";

const realFetch = globalThis.fetch;
const ROUTER = { refresh: () => undefined } as unknown as AppRouterInstance;

afterEach(() => {
	globalThis.fetch = realFetch;
});

test("a pick reads the contracts hub again", async () => {
	const sent: string[] = [];
	globalThis.fetch = ((path: string) => {
		sent.push(path);
		return Promise.resolve(Response.json({}));
	}) as unknown as typeof fetch;
	const client = new QueryClient();
	client.setQueryData(CONTRACTS_HUB_KEY, { contracts: [] });
	let closed = 0;
	const got: ReturnType<typeof usePickContract>[] = [];
	const Page = () => {
		got.push(
			usePickContract("OURS", () => {
				closed += 1;
			})
		);
		return null;
	};
	renderToStaticMarkup(
		createElement(
			AppRouterContext.Provider,
			{ value: ROUTER },
			createElement(QueryClientProvider, { client }, createElement(Page))
		)
	);
	await got[0]?.mutateAsync("65f000000000000000000001");
	expect(sent).toEqual(["/api/guilds/OURS/contracts"]);
	expect(closed).toBe(1);
	expect(client.getQueryState(CONTRACTS_HUB_KEY)?.isInvalidated).toBe(true);
});

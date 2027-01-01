/// <reference types="bun" />
// A block or unblock the server refused goes back to what the page knew. When
// it knew nothing yet, the guess goes away, so the page shows what the server
// sent and not the change that failed (#6666).
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	spyOn,
	test,
} from "bun:test";
import type { BlockStatus } from "@hype/contracts/blocks";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { toast } from "@/lib/toast";

import { blockKeys, useSetBlock } from "./block-queries";

const STEAM_ID = "76561198000000001";
const KEY = blockKeys.status(STEAM_ID);

const realFetch = globalThis.fetch;
const failed = spyOn(toast, "error");

beforeEach(() => {
	failed.mockClear();
});

afterEach(() => {
	globalThis.fetch = realFetch;
});

afterAll(() => {
	failed.mockRestore();
});

/** Presses the button while the server says no; `seen` is what it showed. */
async function refused(client: QueryClient, blocked: boolean) {
	const seen: unknown[] = [];
	globalThis.fetch = (() => {
		seen.push(client.getQueryData<BlockStatus>(KEY)?.blocked);
		return Promise.resolve(
			Response.json({ error: { code: "NO", message: "No" } }, { status: 409 })
		);
	}) as unknown as typeof fetch;
	const got: ReturnType<typeof useSetBlock>[] = [];
	const Page = () => {
		got.push(useSetBlock(STEAM_ID));
		return null;
	};
	renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<Page />
		</QueryClientProvider>
	);
	await got[0]?.mutateAsync(blocked).catch(() => undefined);
	return seen;
}

describe("a change the server refused", () => {
	test.each([true, false])(
		"leaves no guess when nothing was read yet (blocked: %p)",
		async (blocked) => {
			const client = new QueryClient();
			expect(await refused(client, blocked)).toEqual([blocked]);
			expect(client.getQueryData(KEY)).toBeUndefined();
			expect(failed).toHaveBeenCalledTimes(1);
		}
	);

	test("goes back to what was read, and that is read again", async () => {
		const client = new QueryClient();
		const before: BlockStatus = { blocked: true, steamId: STEAM_ID };
		client.setQueryData(KEY, before);
		expect(await refused(client, false)).toEqual([false]);
		expect(client.getQueryData<BlockStatus>(KEY)).toEqual(before);
		expect(client.getQueryState(KEY)?.isInvalidated).toBe(true);
	});
});

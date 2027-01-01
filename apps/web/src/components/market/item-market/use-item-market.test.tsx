/// <reference types="bun" />
// A buy order whose answer got lost: pressing again repeats it with the same
// Idempotency-Key, but once the player cancelled it the same order is a new
// one. With the old key the server only said "placed" again, without an order.
import { afterAll, afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { IDEMPOTENCY_HEADER } from "@hype/contracts/idempotency";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { toast } from "@/lib/toast";

import type { PlaceBuyOrderBody } from "./types";
import { useItemMarket } from "./use-item-market";

const ORDERS = "/api/market/orders";
const ORDER_ID = "c".repeat(24);

const realFetch = globalThis.fetch;
const toasts = [spyOn(toast, "error"), spyOn(toast, "success")];
/** The keys the buy orders went out with. */
let placed: (string | null)[] = [];
let lost = 0;

beforeEach(() => {
	placed = [];
	lost = 0;
	globalThis.fetch = ((path: string, init?: RequestInit) => {
		if (path === ORDERS) {
			placed.push(new Headers(init?.headers).get(IDEMPOTENCY_HEADER));
			if (lost > 0) {
				lost -= 1;
				return Promise.reject(new TypeError("Failed to fetch"));
			}
		}
		return Promise.resolve(
			Response.json({ held: 500, id: ORDER_ID, refunded: 500 })
		);
	}) as unknown as typeof fetch;
});

afterEach(() => {
	globalThis.fetch = realFetch;
});

afterAll(() => {
	for (const shown of toasts) {
		shown.mockRestore();
	}
});

/** The open page of one item, with the actions of its buy orders. */
function openPage(itemId: string) {
	const got: ReturnType<typeof useItemMarket>[] = [];
	const Page = () => {
		got.push(useItemMarket(itemId, {}, true));
		return null;
	};
	const router = { refresh: () => undefined } as AppRouterInstance;
	renderToStaticMarkup(
		<AppRouterContext.Provider value={router}>
			<QueryClientProvider client={new QueryClient()}>
				<Page />
			</QueryClientProvider>
		</AppRouterContext.Provider>
	);
	const { cancel, place } = got[0] as ReturnType<typeof useItemMarket>;
	const body: PlaceBuyOrderBody = {
		allowAboveListing: false,
		itemId,
		price: "5.00",
		quantity: 1,
	};
	return {
		cancel: () => cancel.mutateAsync(ORDER_ID),
		place: () => place.mutateAsync(body).catch(() => undefined),
	};
}

test("the same order after a lost answer and a cancel is a new order", async () => {
	const page = openPage("a".repeat(24));
	lost = 1;
	await page.place();
	await page.cancel();
	await page.place();
	expect(placed).toHaveLength(2);
	expect(placed[0]).toBeTruthy();
	expect(placed[1]).toBeTruthy();
	expect(placed[1]).not.toBe(placed[0]);
});

test("without a cancel it is the same order", async () => {
	const page = openPage("b".repeat(24));
	lost = 1;
	await page.place();
	await page.place();
	expect(placed).toHaveLength(2);
	expect(placed[0]).toBeTruthy();
	expect(placed[1]).toBe(placed[0] as string);
});

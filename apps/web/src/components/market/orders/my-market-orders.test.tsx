/// <reference types="bun" />
// An item trade with credits on top only said "Items" in both lists.
import { describe, expect, test } from "bun:test";
import { QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import type { MySale } from "@/components/market/item-market/types";
import { MARKET_KEY } from "@/components/market/use-market-action";
import { createQueryClient } from "@/components/providers";

import { MyOrdersList } from "./my-market-orders";

const TAGS = /<[^>]+>/g;

const text = (side: "bought" | "sold", extraCredits: number, fee: number) => {
	const sale: MySale = {
		extraCredits,
		fee,
		forItems: true,
		id: "sale",
		item: null,
		price: 0,
		side,
		soldAt: "2026-12-01T12:00:00.000Z",
		viaAuction: false,
		viaBuyOrder: false,
	};
	const client = createQueryClient({ me: null });
	client.setQueryData([...MARKET_KEY, "my-orders", "sales", side], {
		pageParams: [null],
		pages: [{ items: [sale], nextCursor: null }],
	});
	return renderToStaticMarkup(
		<AppRouterContext.Provider value={{} as AppRouterInstance}>
			<QueryClientProvider client={client}>
				<MyOrdersList view={side} />
			</QueryClientProvider>
		</AppRouterContext.Provider>
	).replace(TAGS, " ");
};

describe("the credits on top of an item trade (#4276)", () => {
	test("the seller reads them after the fee", () => {
		const row = text("sold", 12_345, 617);
		expect(row).toContain("Items");
		expect(row).toContain("117.28");
		expect(row).not.toContain("123.45");
	});

	test("the buyer reads all of them", () => {
		const row = text("bought", 12_345, 617);
		expect(row).toContain("Items");
		expect(row).toContain("123.45");
	});

	test("a trade for items alone names no credits", () => {
		const row = text("sold", 0, 0);
		expect(row).toContain("Items");
		expect(row).not.toContain("$");
	});
});

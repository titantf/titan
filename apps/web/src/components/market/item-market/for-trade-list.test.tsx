/// <reference types="bun" />
import { expect, test } from "bun:test";

import type { Listing } from "@/components/market/types";
import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { ForTradeList } from "./for-trade-list";

const LISTING: Listing = {
	createdAt: "2026-12-01T00:00:00.000Z",
	forItems: true,
	id: "6b17c15cc0fdef37b62cd290",
	item: null,
	legacyId: null,
	price: 0,
	seller: {
		avatar: "",
		legacyId: null,
		name: "Seller",
		nameColor: "",
		steamId: "76561198000000001",
		userId: "6b17c15cc0fdef37b62cd291",
	},
	viewerCanFulfil: false,
	wants: [],
};

const list = (more: boolean) =>
	renderWithSwitches(
		<ForTradeList
			listings={{ data: [LISTING], error: null, retry: () => undefined }}
			more={more}
			onTrade={() => undefined}
			pending={false}
			viewer={null}
		/>,
		null
	);

test("the count says when more listings can load", () => {
	expect(list(false)).toContain("1 listed, instant");
	expect(list(true)).toContain("1+ listed, instant");
});

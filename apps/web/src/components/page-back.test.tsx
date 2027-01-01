/// <reference types="bun" />
// Back brings the first answer of a visited page again. The site's query client
// must know how old it is, or the shop and Contracts show it as new (#6821).
import { expect, test } from "bun:test";
import type { ShopSeasonal } from "@hype/contracts/shop-seasonal";
import type { SupplyPage } from "@hype/contracts/supply";
import { QueryClientProvider, type QueryKey } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { seenAt } from "@/lib/page-answer";

import { useSeasonal } from "./commerce/seasonal/use-seasonal";
import { createQueryClient } from "./providers";
import {
	SUPPLY_LIMITED_KEY,
	SUPPLY_PAGE_KEY,
	useLimitedOffers,
	useSupplyPage,
} from "./supply/hooks";

const OLD = Date.now() - 400_000;
const NOW = new Date(OLD).toISOString();

/** When the query `queryKey` says its answer came, once `useHook` ran. */
function ageOf(useHook: () => unknown, queryKey: QueryKey) {
	const client = createQueryClient({ me: null });
	const Page = () => {
		useHook();
		return null;
	};
	renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<Page />
		</QueryClientProvider>
	);
	const at = client.getQueryState(queryKey)?.dataUpdatedAt;
	client.clear();
	return at;
}

test("an old answer keeps its age on the seasonal items", () => {
	const answer: ShopSeasonal = { items: [], now: NOW };
	seenAt(answer, OLD);
	const key = ["commerce", "shop", "seasonal"];
	expect(ageOf(() => useSeasonal(answer), key)).toBe(OLD);
});

test("an old answer keeps its age in the Supply Store", () => {
	const answer = { now: NOW } as SupplyPage;
	seenAt(answer, OLD);
	expect(ageOf(() => useSupplyPage(answer), SUPPLY_PAGE_KEY)).toBe(OLD);
	expect(ageOf(() => useLimitedOffers(answer), SUPPLY_LIMITED_KEY)).toBe(OLD);
});

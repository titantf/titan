/// <reference types="bun" />
// The card showed "https://titan.tf/trading" and no more of the link on a
// phone: a one-line field that shared its row with two buttons.
import { describe, expect, test } from "bun:test";
import { QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { createQueryClient } from "@/components/providers";

import { TradeUrlCard } from "./trading-views";
import { MARKET_KEY } from "./use-market-action";

const FIELD = /<textarea[^>]*>([^<]*)<\/textarea>/;
const CLASS = /class="([^"]*)"/;

const card = () => {
	const client = createQueryClient({ me: null });
	client.setQueryData([...MARKET_KEY, "trade-url"], {
		partner: "123",
		secret: "abcd1234",
	});
	return renderToStaticMarkup(
		<AppRouterContext.Provider value={{} as AppRouterInstance}>
			<QueryClientProvider client={client}>
				<TradeUrlCard />
			</QueryClientProvider>
		</AppRouterContext.Provider>
	);
};

describe("TradeUrlCard", () => {
	test("the whole link shows: it wraps and takes a row of its own", () => {
		const field = FIELD.exec(card());
		expect(field?.[1]).toContain("partner=123&amp;secret=abcd1234");
		const classes = CLASS.exec(field?.[0] ?? "")?.[1]?.split(" ") ?? [];
		expect(classes).toContain("break-all");
		expect(classes).toContain("basis-80");
	});

	test("copy and Regenerate stay with it", () => {
		const html = card();
		expect(html).toContain('aria-label="Copy trade URL"');
		expect(html).toContain("Regenerate");
	});
});

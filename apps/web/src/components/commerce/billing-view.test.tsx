/// <reference types="bun" />
// Under Gems every order said "Paid", also one that still waited or failed.
import { describe, expect, test } from "bun:test";
import { QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { createQueryClient } from "@/components/providers";

import { BillingView } from "./billing-view";
import { STATUS_LABEL } from "./format";
import type { OrderStatus } from "./types";

const TAGS = /<[^>]+>/g;
const STATUSES = Object.keys(STATUS_LABEL) as OrderStatus[];

/** The words of each gem order's row, by its number. */
const rows = () => {
	const html = renderToStaticMarkup(
		<AppRouterContext.Provider value={{} as AppRouterInstance}>
			<QueryClientProvider client={createQueryClient({ me: null })}>
				<BillingView
					initial={{
						donations: [],
						gems: STATUSES.map((status, index) => ({
							amount: 24,
							date: "2026-12-01T12:00:00.000Z",
							gemsSpent: 0,
							id: `order-${index}`,
							invoice: 7001 + index,
							priceCents: 4800,
							status,
							txHash: "",
							type: "Buy Gems",
						})),
						giftcards: [],
						payments: [],
						subscription: null,
					}}
				/>
			</QueryClientProvider>
		</AppRouterContext.Provider>
	);
	const texts = html.split("<tr").map((row) => row.replace(TAGS, " "));
	return (index: number) =>
		texts.find((row) => row.includes(String(7001 + index))) ?? "";
};

describe("the gem orders in Billing", () => {
	test("only a delivered one says Paid, the others their state (#4328)", () => {
		const row = rows();
		for (const [index, status] of STATUSES.entries()) {
			expect(row(index)).toContain("Buy Gems");
			if (status === "delivered") {
				expect(row(index)).toContain("Paid");
			} else {
				expect(row(index)).not.toContain("Paid");
				expect(row(index)).toContain(STATUS_LABEL[status]);
			}
		}
	});
});

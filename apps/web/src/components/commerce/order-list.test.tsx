/// <reference types="bun" />
// Orders showed the days of the device's zone, Billing those of the zone
// from Settings (#6161). Without a choice the first page is in UTC.
import { afterEach, expect, test } from "bun:test";
import { QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { createQueryClient } from "@/components/providers";

import { OrderList } from "./order-list";

const processZone = process.env.TZ;
afterEach(() => {
	process.env.TZ = processZone ?? "UTC";
});

test("an order stands on the day and in the month of the shown zone", () => {
	// 22:00 UTC on 31 December is 1 January in Singapore.
	process.env.TZ = "Asia/Singapore";
	const html = renderToStaticMarkup(
		<QueryClientProvider client={createQueryClient({ me: null })}>
			<OrderList
				orders={[
					{
						amount: 24,
						date: "2026-12-31T22:00:00.000Z",
						gemsSpent: 0,
						id: "order-1",
						invoice: 7001,
						priceCents: 4800,
						status: "delivered",
						txHash: "",
						type: "Buy Gems",
					},
				]}
			/>
		</QueryClientProvider>
	);
	expect(html).toContain("December 2026");
	expect(html).toContain("Dec 31, 2026");
	expect(html).not.toContain("2027");
});

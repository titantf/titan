/// <reference types="bun" />

// A new invoice carries the item of the picked server's plan (#6205).
import { expect, test } from "bun:test";
import type { SponsoredServer } from "@hype/contracts/support";
import { QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { createQueryClient } from "@/components/providers";

import { InvoiceForm } from "./invoice-form";
import { withOrder } from "./invoice-order";

const server = (number: number, plan: string, amountCents: number) =>
	({
		amountCents,
		gamemode: "MvM",
		hostname: `Server ${number}`,
		number,
		plan,
		region: "Frankfurt, Germany",
	}) as SponsoredServer;

const orders = [
	server(1, "Annually", 12_000),
	server(2, "Monthly", 1000),
	server(3, "Biannually", 6000),
];

test("the form opens with the first server's plan item and says what it does", () => {
	const page = renderToStaticMarkup(
		<AppRouterContext.Provider value={{} as AppRouterInstance}>
			<QueryClientProvider client={createQueryClient({ me: null })}>
				<InvoiceForm orders={orders} />
			</QueryClientProvider>
		</AppRouterContext.Provider>
	);
	expect(page).toContain('value="startup_annually"');
	expect(page).toContain("startup_monthly ends the server");
});

test("another server brings its own plan item and price", () => {
	const first = {
		description: "Server Sponsor",
		itemId: "startup_annually",
		orderNumber: "1",
		price: "120.00",
	};
	const second = withOrder(first, orders, "2");
	expect(second).toEqual({
		description: "Server Sponsor",
		itemId: "startup_monthly",
		orderNumber: "2",
		price: "10.00",
	});
	expect(withOrder(second, orders, "3").itemId).toBe("startup_biannually");
});

test("an item that staff typed stays when the server changes", () => {
	const typed = { itemId: "startup_region", orderNumber: "1", price: "5.00" };
	expect(withOrder(typed, orders, "2").itemId).toBe("startup_region");
});

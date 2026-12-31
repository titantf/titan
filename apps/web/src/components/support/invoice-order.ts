import type { SponsoredServer } from "@hype/contracts/support";

type Order = Pick<SponsoredServer, "amountCents" | "number" | "plan">;

/** A server's own price: what it was ordered at (live Alchemy price, #672). */
export const priceOf = (order: Order | undefined) =>
	order ? (order.amountCents / 100).toFixed(2) : "";

/** The item of a server's plan, as its renewal invoices carry it. */
export const itemOf = (order: Order | undefined) =>
	`startup_${(order?.plan ?? "Monthly").toLowerCase()}`;

/**
 * The fields that follow the server picked for a new invoice. An item that
 * staff typed for something else stays: a plan item in its place would end the
 * server when the invoice expires unpaid.
 */
export function withOrder<
	T extends { itemId: string; orderNumber: string; price: string },
>(values: T, orders: readonly Order[], orderNumber: string): T {
	const find = (number: string) =>
		orders.find((order) => String(order.number) === number);
	const next = find(orderNumber);
	return {
		...values,
		itemId:
			values.itemId === itemOf(find(values.orderNumber))
				? itemOf(next)
				: values.itemId,
		orderNumber,
		price: priceOf(next),
	};
}

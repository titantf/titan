// Renewals that were declined at first and paid days later, whose webhook then
// never reached us. Polar makes the order on the renewal day and tries the
// card again until 21 days after the first failure, so such an order is often
// too old for ./recover-orders when it is paid.
//
// By then staff may have given the month by hand, so nothing is delivered or
// written here: staff get one message per order and decide.
import { toPolarOrder } from "@hype/auth/lib/polar-payloads";
import { CheckoutIntentModel, PaymentOrderModel } from "@hype/db";

import { cardMessage } from "../discord-feeds/card";
import { type PostDeps, postToFeed } from "../discord-feeds/post";
import {
	checkoutOf,
	ownersOf,
	type PolarOrderRow,
	type PolarOrdersApi,
	RECOVER_WINDOW_MS,
} from "./recover-orders";

/** Polar's last try is 21 days after the first failure; two to spare. */
export const LATE_RENEWAL_WINDOW_MS = 23 * 24 * 60 * 60 * 1000;
/** Polar sends a webhook up to ten times, at most 20 minutes apart. Staff must
 * not give by hand what one of those still delivers. */
export const WEBHOOK_TRIES_MS = 4 * 60 * 60 * 1000;
const PAGE_SIZE = 100;
const CALL_TIMEOUT_SECONDS = 20;
const ALERT_COLOR = 0xff_3b_30;

export interface LateRenewals {
	/** Renewals staff were told about in this run (Polar order ids). */
	told: string[];
	/** Orders that could not be read, or whose message was not posted. */
	unsettled: { error: string; id: string }[];
}

/** The Discord message: Polar order id, product and amount only. */
export function lateRenewalMessage(order: {
	currency: string;
	description: string;
	id: string;
	product: { name: string } | null;
	totalAmount: number;
}): Record<string, unknown> {
	return cardMessage({
		color: ALERT_COLOR,
		description: [
			`Polar order: \`${order.id}\``,
			`Product: ${order.product?.name ?? order.description}`,
			`Paid: ${(order.totalAmount / 100).toFixed(2)} ${order.currency.toUpperCase()}`,
			"This renewal is more than three days old and paid, but Polar's message about it never reached us. Nothing was delivered.",
			"Check first whether it was already given by hand. If not, deliver it by hand or refund the order in Polar.",
		].join("\n"),
		title: "Late renewal was not delivered",
	});
}

/** A paid renewal whose webhook is not on its way any more. */
function isLateRenewal(row: PolarOrderRow, now: Date): boolean {
	const changed = row.modified_at ? Date.parse(row.modified_at) : 0;
	return (
		row.status === "paid" &&
		row.billing_reason === "subscription_cycle" &&
		now.getTime() - changed >= WEBHOOK_TRIES_MS
	);
}

async function listLate(
	api: PolarOrdersApi,
	now: Date,
	signal?: AbortSignal
): Promise<PolarOrderRow[]> {
	const rows: PolarOrderRow[] = [];
	const orders = api.iterList(
		{
			created_after: new Date(
				now.getTime() - LATE_RENEWAL_WINDOW_MS
			).toISOString(),
			// Younger ones are delivered by ./recover-orders.
			created_before: new Date(now.getTime() - RECOVER_WINDOW_MS).toISOString(),
			limit: PAGE_SIZE,
			product_billing_type: "recurring",
			sorting: ["-created_at"],
			status: "paid",
		},
		{ timeout: CALL_TIMEOUT_SECONDS }
	);
	for await (const row of orders) {
		signal?.throwIfAborted();
		if (isLateRenewal(row, now)) {
			rows.push(row);
		}
	}
	return rows;
}

/** Tells staff about every late renewal of ours that we have no payment of,
 * once each. */
export async function reportLateRenewals({
	api,
	deps = {},
	now = new Date(),
	signal,
}: {
	api: PolarOrdersApi;
	deps?: PostDeps;
	now?: Date;
	signal?: AbortSignal;
}): Promise<LateRenewals> {
	const found: LateRenewals = { told: [], unsettled: [] };
	// No checkout was ever made here (a new or test server): nothing to ask.
	if (!(await CheckoutIntentModel.exists({}))) {
		return found;
	}
	const rows = await listLate(api, now, signal);
	const [owners, settled] = await Promise.all([
		ownersOf(rows),
		PaymentOrderModel.distinct("polarOrderId", {
			polarOrderId: { $in: rows.map((row) => row.id) },
			status: { $ne: "processing" },
		}),
	]);
	const known = new Set<string>(settled);
	for (const row of rows) {
		signal?.throwIfAborted();
		const owner = owners.get(checkoutOf(row) ?? "");
		if (!owner || known.has(row.id)) {
			continue;
		}
		try {
			const order = toPolarOrder(row);
			// Nothing charged is nothing owed (./polar delivers nothing for it).
			if (order.customer.externalId !== owner || order.totalAmount <= 0) {
				continue;
			}
			// biome-ignore lint/performance/noAwaitInLoops: Discord limits posts per channel; send one at a time
			const result = await postToFeed(
				"tickets",
				`renewal-late:${order.id}`,
				lateRenewalMessage(order),
				{},
				deps
			);
			if (result === "sent" || result === "queued") {
				found.told.push(order.id);
			} else if (result !== "duplicate") {
				found.unsettled.push({
					error: `tickets channel: ${result}`,
					id: order.id,
				});
			}
		} catch (error) {
			// One bad order must not hide the others.
			found.unsettled.push({
				error: error instanceof Error ? error.message : String(error),
				id: row.id,
			});
		}
	}
	return found;
}

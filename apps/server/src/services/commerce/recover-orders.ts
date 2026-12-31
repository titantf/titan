// Paid Polar orders whose webhook never reached us (a long outage, retries
// that ran out): found in Polar's own order list and handed to the same
// fulfilment as the webhook. That is idempotent per Polar order, so a webhook
// that still arrives, or a second run, changes nothing.
//
// Only orders of checkouts this server made count: the CheckoutIntent of the
// order (or, for a renewal, of its subscription) must belong to the order's
// customer. Everything else at Polar is left alone. The client is injected,
// so tests never reach Polar.
import type { PolarFulfilment } from "@hype/auth/lib/polar-hooks";
import { toPolarOrder } from "@hype/auth/lib/polar-payloads";
import { CheckoutIntentModel, PaymentOrderModel } from "@hype/db";

import { linkCheckout } from "./payment-outcome";
import type { PolarCallOptions } from "./polar-client";
import type { ObjectId } from "./types";

/** What this reads of Polar's order; `toPolarOrder` checks the rest. */
export interface PolarOrderRow {
	billing_reason?: string;
	checkout_id: string | null;
	id: string;
	modified_at?: string | null;
	status: string;
	subscription: { checkout_id: string | null } | null;
}

/** The one call made to Polar; the SDK's `polar.orders` satisfies it. */
export interface PolarOrdersApi {
	/** Every matching order, page after page. */
	iterList: (
		query: {
			created_after: string;
			created_before: string;
			limit: number;
			product_billing_type?: "recurring";
			sorting: ["-created_at"];
			status: "paid";
		},
		options: PolarCallOptions
	) => AsyncIterable<PolarOrderRow>;
}

/** Orders older than this are left to staff (./late-renewals tells them). */
export const RECOVER_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
/** Younger orders are the webhook's: it normally arrives in seconds. */
export const WEBHOOK_HEAD_START_MS = 10 * 60 * 1000;
const PAGE_SIZE = 100;
const CALL_TIMEOUT_SECONDS = 20;

export interface RecoverSummary {
	/** Paid orders Polar listed. */
	checked: number;
	/** Orders we did not have, now handled (Polar order ids). */
	recovered: string[];
	/** Handled, but nothing could be delivered; staff got the usual alert. */
	undelivered: string[];
	/** Handling threw; the next run tries again. */
	unsettled: { error: string; id: string }[];
}

interface KnownPayment {
	_id: ObjectId;
	polarOrderId: string;
	status: string;
}

export const checkoutOf = (row: PolarOrderRow): string | null =>
	row.checkout_id ?? row.subscription?.checkout_id ?? null;

async function listPaid(
	api: PolarOrdersApi,
	now: Date,
	signal?: AbortSignal
): Promise<PolarOrderRow[]> {
	const rows: PolarOrderRow[] = [];
	const orders = api.iterList(
		{
			created_after: new Date(now.getTime() - RECOVER_WINDOW_MS).toISOString(),
			created_before: new Date(
				now.getTime() - WEBHOOK_HEAD_START_MS
			).toISOString(),
			limit: PAGE_SIZE,
			sorting: ["-created_at"],
			status: "paid",
		},
		{ timeout: CALL_TIMEOUT_SECONDS }
	);
	for await (const row of orders) {
		signal?.throwIfAborted();
		// A refunded order must never be granted, whatever the filter returned.
		if (row.status === "paid") {
			rows.push(row);
		}
	}
	return rows;
}

/** Who made each checkout: Polar checkout id → user id. */
export async function ownersOf(
	rows: PolarOrderRow[]
): Promise<Map<string, string>> {
	const checkoutIds = rows.map(checkoutOf).filter((id) => id !== null);
	const intents = await CheckoutIntentModel.find(
		{ polarCheckoutId: { $in: checkoutIds } },
		{ polarCheckoutId: 1, userId: 1 }
	).lean<{ polarCheckoutId: string; userId: ObjectId }[]>();
	return new Map(intents.map((i) => [i.polarCheckoutId, String(i.userId)]));
}

type Handling = "known" | "not-ours" | "recovered" | "undelivered";

/** Hand one order to the fulfilment, unless we have it or it is not ours. */
async function settle(
	row: PolarOrderRow,
	owner: string | undefined,
	payment: KnownPayment | undefined,
	fulfil: PolarFulfilment["orderPaid"]
): Promise<Handling> {
	if (!owner) {
		return "not-ours";
	}
	if (payment && payment.status !== "processing") {
		// Paid before checkouts kept their payment: fill it in.
		if (row.checkout_id) {
			await linkCheckout(row.checkout_id, owner, payment._id);
		}
		return "known";
	}
	const order = toPolarOrder(row);
	if (order.customer.externalId !== owner) {
		return "not-ours";
	}
	await fulfil(order);
	const failed = await PaymentOrderModel.exists({
		polarOrderId: order.id,
		status: "failed",
	});
	return failed ? "undelivered" : "recovered";
}

/** One pass over the recent paid orders at Polar. */
export async function recoverPaidOrders({
	api,
	fulfil,
	now = new Date(),
	signal,
}: {
	api: PolarOrdersApi;
	/** The webhook's own order handling. */
	fulfil: PolarFulfilment["orderPaid"];
	now?: Date;
	signal?: AbortSignal;
}): Promise<RecoverSummary> {
	const summary: RecoverSummary = {
		checked: 0,
		recovered: [],
		undelivered: [],
		unsettled: [],
	};
	// No checkout was ever made here (a new or test server): nothing to ask.
	if (!(await CheckoutIntentModel.exists({}))) {
		return summary;
	}
	const rows = await listPaid(api, now, signal);
	summary.checked = rows.length;
	const [owners, known] = await Promise.all([
		ownersOf(rows),
		PaymentOrderModel.find(
			{ polarOrderId: { $in: rows.map((row) => row.id) } },
			{ polarOrderId: 1, status: 1 }
		).lean<KnownPayment[]>(),
	]);
	const payments = new Map(known.map((p) => [p.polarOrderId, p]));

	for (const row of rows) {
		signal?.throwIfAborted();
		try {
			// biome-ignore lint/performance/noAwaitInLoops: each order is its own transaction; one at a time
			const handling = await settle(
				row,
				owners.get(checkoutOf(row) ?? ""),
				payments.get(row.id),
				fulfil
			);
			if (handling === "recovered" || handling === "undelivered") {
				summary[handling].push(row.id);
			}
		} catch (error) {
			// One bad order must not keep the others from being delivered.
			summary.unsettled.push({
				error: error instanceof Error ? error.message : String(error),
				id: row.id,
			});
		}
	}
	return summary;
}

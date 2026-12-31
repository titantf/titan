// Chargebacks the player won. Polar takes that money without an order.refunded
// (it ends a subscription, which our webhook handles, but says nothing about a
// single purchase), so an hourly job reads the lost disputes and takes back
// what those orders granted, exactly as a full refund does. An order we do not
// have yet is recorded as refunded, so a late order.paid grants nothing.
// Idempotent: an order that was taken back is skipped. Only behind
// POLAR_TAKE_BACK_LOST_DISPUTES (jobs/recover-card-orders.ts). The client is
// injected, so tests never reach Polar.
import { CheckoutIntentModel, PaymentOrderModel } from "@hype/db";

import type { PolarCallOptions } from "./polar-client";
import { revertLostOrder } from "./polar-refund";

/** The one call made to Polar; the SDK's `polar.disputes` satisfies it. */
export interface PolarDisputesApi {
	/** Every matching dispute, page after page. */
	iterList: (
		query: { limit: number; status: "lost" },
		options: PolarCallOptions
	) => AsyncIterable<{ order_id: string }>;
}

const PAGE_SIZE = 100;
const CALL_TIMEOUT_SECONDS = 20;

export interface LostDisputesSummary {
	/** Handling threw; the next run tries again. */
	failed: { error: string; id: string }[];
	/** Polar order ids whose grant was taken back in this run. */
	reverted: string[];
}

/** Orders with a lost dispute that are not recorded as refunded yet. */
async function openLostOrders(
	api: PolarDisputesApi,
	signal?: AbortSignal
): Promise<string[]> {
	const lost = new Set<string>();
	const disputes = api.iterList(
		{ limit: PAGE_SIZE, status: "lost" },
		{ timeout: CALL_TIMEOUT_SECONDS }
	);
	for await (const dispute of disputes) {
		signal?.throwIfAborted();
		lost.add(dispute.order_id);
	}
	const settled = await PaymentOrderModel.find(
		{
			polarOrderId: { $in: [...lost] },
			status: "refunded",
		},
		{ polarOrderId: 1 }
	).lean<{ polarOrderId: string }[]>();
	for (const { polarOrderId } of settled) {
		lost.delete(polarOrderId);
	}
	return [...lost];
}

/** One pass over the lost disputes at Polar. */
export async function takeBackLostDisputes(
	api: PolarDisputesApi,
	signal?: AbortSignal
): Promise<LostDisputesSummary> {
	const summary: LostDisputesSummary = { failed: [], reverted: [] };
	// No checkout was ever made here (a new or test server): nothing to ask.
	if (!(await CheckoutIntentModel.exists({}))) {
		return summary;
	}
	for (const id of await openLostOrders(api, signal)) {
		if (signal?.aborted) {
			break; // the next run does the rest
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one order at a time, each in its own transaction
			if (await revertLostOrder(id)) {
				summary.reverted.push(id);
			}
		} catch (error) {
			// One bad order must not keep the others from being taken back.
			summary.failed.push({
				error: error instanceof Error ? error.message : String(error),
				id,
			});
		}
	}
	return summary;
}

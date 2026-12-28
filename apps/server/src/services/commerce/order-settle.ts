// What happens to the player when an exchange order is delivered, fails or is
// refunded: gems and stock back, and the notification. Used by the staff queue
// (./exchange-admin) and by withdrawals the trade bot sends
// (../tradebot/payouts). The caller moves the order's status first, in the
// same transaction, so each of these runs once per order.
import { StockModel } from "@hype/db";
import { credit } from "@hype/db/lib/wallet";

import { collectDebt } from "../tradebot/collect-debt";
import { SCRAP_PER_REFINED, WITHDRAW_GEMS_PER_REFINED } from "./constants";
import type { ExchangeOrderLean } from "./exchange";
import type { ClientSession } from "./types";
import { notify } from "./users";

export type AdminOrderAction = "deliver" | "fail" | "refund";

/** Gems a refund of this order gives back (exact amount taken, 0 for other types). */
export const refundGemsOf = (
	o: Pick<ExchangeOrderLean, "amount" | "gemsSpent" | "type">
): number => {
	if (o.type !== "Withdraw Gems") {
		return 0;
	}
	return (
		o.gemsSpent ||
		Math.round((o.amount / SCRAP_PER_REFINED) * WITHDRAW_GEMS_PER_REFINED)
	);
};

/** Return reserved stock of refunded or cancelled orders. */
export async function releaseStock(
	orders: ExchangeOrderLean[],
	session: ClientSession
): Promise<void> {
	const back = { key: 0, refined: 0 };
	for (const o of orders) {
		back[o.type === "Buy Keys" ? "key" : "refined"] += o.stockReserved ?? 0;
	}
	for (const type of ["key", "refined"] as const) {
		if (back[type]) {
			// biome-ignore lint/performance/noAwaitInLoops: two sequential writes in one transaction session
			await StockModel.updateOne(
				{ type },
				{ $inc: { quantity: back[type] } },
				{ session }
			);
		}
	}
}

/** Notifications (+ refunds) for one user's processed orders. */
export async function settleUser(
	action: AdminOrderAction,
	uid: string,
	orders: ExchangeOrderLean[],
	session: ClientSession
): Promise<void> {
	const payload = { orders: orders.map((o) => String(o._id)) };
	if (action === "deliver") {
		await notify(
			{
				message:
					"Your exchange order has been delivered. If you did not receive it, please read https://titan.tf/docs/economy/gems#delivered-but-nothing-arrived or open a support ticket.",
				payload,
				recipientId: uid,
				title: "Order Delivered",
				type: "exchange.delivered",
			},
			session
		);
		return;
	}
	if (action === "fail") {
		await notify(
			{
				message:
					"Your exchange order could not be delivered. Please read https://titan.tf/docs/economy/gems#when-an-order-failed for more information.",
				payload,
				recipientId: uid,
				title: "Order Failed",
				type: "exchange.failed",
			},
			session
		);
		return;
	}
	const gems = orders.reduce((sum, o) => sum + refundGemsOf(o), 0);
	let paid = 0;
	await releaseStock(orders, session);
	for (const o of orders) {
		const back = refundGemsOf(o);
		if (back > 0) {
			// biome-ignore lint/performance/noAwaitInLoops: writes share one transaction session
			await credit(uid, "gems", back, {
				reason: "exchange.refund",
				ref: { id: o._id, type: "ExchangeOrder" },
				session,
			});
			paid += await collectDebt(uid, back, session);
		}
	}
	await notify(
		{
			message:
				gems > 0
					? `Your gems exchange order failed and ${gems.toLocaleString("en-US")} gems have been refunded to your account.${paid > 0 ? ` ${paid.toLocaleString("en-US")} of them paid what you still owed for a payment that was taken back.` : ""} Please read https://titan.tf/docs/economy/gems#when-an-order-failed for more information.`
					: "Your exchange order failed and has been marked as refunded. Please read https://titan.tf/docs/economy/gems#when-an-order-failed for more information.",
			payload: { ...payload, gems },
			recipientId: uid,
			title: "Order Failed",
			type: "exchange.refunded",
		},
		session
	);
}

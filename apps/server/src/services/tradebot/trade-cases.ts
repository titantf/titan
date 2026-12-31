// Trade cases (#1253): the staff view of every bot trade that is not simply
// done, and the bot's report of an offer Steam put in escrow.
//
//   held      the order is held (escrow hold policy, or InEscrow on Steam) or
//             the player had a trade hold when the order was made, or the bot's
//             own offer was accepted for an order that was already paid or
//             long over (the last one until staff pay that order out)
//   pending   an order waits for the player's offer, or the bot accepted one
//             and waits for Steam (mobile confirmation, InEscrow, Complete)
//   reversed  a paid trade Steam reversed: what was taken back, what is owed
//   failed    orders that closed without a payment, with the Steam reason
import { KeyPaymentModel, KeyPaymentOrderModel } from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";
import { withTransaction } from "@hype/db/lib/tx";

import { notify } from "../commerce/users";
import { declineMessage } from "./messages";
import { openDebts } from "./owed";
import { orderTerms } from "./products";
import { type OrderLean, type PaymentLean, serializeHold } from "./records";

export const TRADE_CASE_VIEWS = [
	"held",
	"pending",
	"reversed",
	"failed",
] as const;
export type TradeCaseView = (typeof TRADE_CASE_VIEWS)[number];

const DAY_MS = 86_400_000;
/** Failed and reversed cases are listed for this long. */
const RECENT_MS = 30 * DAY_MS;

export interface TradeCase {
	/** When the case last changed. */
	at: string | null;
	code: string | null;
	hold: ReturnType<typeof serializeHold>;
	id: string;
	/** What the player is told about it. */
	message: string;
	orderId: string | null;
	/** Gems or credits still owed after a reversal, until staff clear it. */
	owed: number;
	payout: number;
	product: string;
	reason: string | null;
	/** Gems or credits taken back after a reversal. */
	revoked: number;
	status: string;
	steamId: string;
	tradeOfferId: string | null;
	userId: string;
}

function orderCase(o: OrderLean): TradeCase {
	const extra = o.botOffer?.state === "extra" ? o.botOffer : null;
	const reason = extra?.reason ?? o.lastDecline?.reason ?? null;
	const terms = orderTerms(o);
	return {
		at: isoOrNull((extra ? null : o.lastDecline?.at) ?? o.updatedAt),
		code: o.code,
		hold: serializeHold(o.tradeHold),
		id: String(o._id),
		message: reason ? declineMessage(reason) : "",
		orderId: String(o._id),
		owed: 0,
		payout: terms.payout,
		product: terms.product,
		reason,
		revoked: 0,
		status: o.status,
		steamId: o.steamId,
		tradeOfferId: extra?.tradeOfferId ?? o.tradeOfferId ?? null,
		userId: String(o.userId),
	};
}

function paymentCase(
	p: PaymentLean,
	code: string | null,
	owed: number
): TradeCase {
	return {
		at: isoOrNull(p.refund?.flaggedAt),
		code,
		hold: null,
		id: String(p._id),
		message: p.refund?.note ?? "",
		orderId: String(p.orderId),
		owed,
		payout: p.payout ?? 0,
		product: p.product ?? "plus",
		reason: p.refund?.reason ?? null,
		revoked: p.refund?.revokedAmount ?? 0,
		status: "reversed",
		steamId: p.steamId,
		tradeOfferId: p.tradeOfferId,
		userId: String(p.userId),
	};
}

const ORDER_FILTERS: Record<
	Exclude<TradeCaseView, "reversed">,
	(since: Date) => Record<string, unknown>
> = {
	failed: (since) => ({
		status: { $in: ["failed", "expired"] },
		updatedAt: { $gte: since },
	}),
	held: (since) => ({
		$or: [
			{ status: "held" },
			{
				status: { $in: ["pending", "accepted"] },
				"tradeHold.status": "held",
			},
			{ "lastDecline.reason": "IN_ESCROW", status: "accepted" },
			{
				$nor: [{ "botOffer.reason": "PAID_LATE", status: "fulfilled" }],
				"botOffer.state": "extra",
				updatedAt: { $gte: since },
			},
		],
	}),
	pending: () => ({ status: { $in: ["pending", "accepted"] } }),
};

/** One staff view of the trade cases, newest first; `userId`: of one player. */
export async function listTradeCases(
	view: TradeCaseView,
	userId?: string,
	now = new Date(),
	limit = 200
): Promise<{ cases: TradeCase[]; view: TradeCaseView }> {
	const since = new Date(now.getTime() - RECENT_MS);
	const player = userId ? { userId } : {};
	if (view !== "reversed") {
		const orders = await KeyPaymentOrderModel.find({
			...ORDER_FILTERS[view](since),
			...player,
		})
			.sort({ updatedAt: -1 })
			.limit(limit)
			.lean<OrderLean[]>();
		return { cases: orders.map(orderCase), view };
	}
	const payments = await KeyPaymentModel.find({
		...player,
		"refund.flaggedAt": { $gte: since },
		"refund.reason": "STEAM_ROLLBACK",
	})
		.sort({ "refund.flaggedAt": -1 })
		.limit(limit)
		.lean<PaymentLean[]>();
	const [orders, debts] = await Promise.all([
		KeyPaymentOrderModel.find(
			{ _id: { $in: payments.map((p) => p.orderId) } },
			{ code: 1 }
		).lean<{ _id: unknown; code: string }[]>(),
		openDebts(payments.map((p) => p.userId)),
	]);
	const owed = new Map(debts.map((d) => [d.paymentId, d.amount]));
	const codes = new Map(orders.map((o) => [String(o._id), o.code]));
	return {
		cases: payments.map((p) =>
			paymentCase(
				p,
				codes.get(String(p.orderId)) ?? null,
				owed.get(String(p._id)) ?? 0
			)
		),
		view,
	};
}

export interface EscrowReport {
	/** Days Steam holds the trade, when the bot knows them. */
	days?: number | undefined;
	orderId: string;
	tradeOfferId: string;
}

/**
 * The bot accepted the order's offer and Steam put it InEscrow: nothing is
 * paid until the trade is Complete. The order and its offer record stay
 * claimed/accepted (the bot fulfils it then); the player is told once, in the
 * same commit, and staff see it under "held".
 */
export async function recordEscrow(
	input: EscrowReport,
	now = new Date()
): Promise<{ marked: boolean }> {
	const days = Math.max(0, Math.round(input.days ?? 0));
	return await withTransaction(async (session) => {
		const order = await KeyPaymentOrderModel.findOneAndUpdate(
			{
				_id: input.orderId,
				"lastDecline.reason": { $ne: "IN_ESCROW" },
				status: { $in: ["accepted", "held"] },
				tradeOfferId: input.tradeOfferId,
			},
			{
				$set: {
					lastDecline: {
						at: now,
						kind: "held",
						reason: "IN_ESCROW",
						tradeOfferId: input.tradeOfferId,
					},
					tradeHold: {
						checkedAt: now,
						days,
						...(days > 0
							? { endsAt: new Date(now.getTime() + days * DAY_MS) }
							: {}),
						status: "held",
					},
				},
			},
			{ returnDocument: "after", session }
		).lean<OrderLean>();
		if (!order) {
			return { marked: false };
		}
		await notify(
			{
				message: declineMessage("IN_ESCROW"),
				payload: { href: "/bank", orderId: String(order._id) },
				recipientId: order.userId,
				title: "Trade on hold at Steam",
				type: "tradebot.escrow",
			},
			session
		);
		return { marked: true };
	});
}

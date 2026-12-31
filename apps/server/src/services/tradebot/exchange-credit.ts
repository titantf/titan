// The gems and credits side of a bot order: add them once when the items have
// arrived, take them back when Steam reverses the trade. Both run inside the
// caller's transaction, next to the payment row that is unique per offer.
import { adminRoleQuery } from "@hype/auth";
import { ExchangeOrderModel, LedgerEntryModel, UserModel } from "@hype/db";
import { credit, debit, getBalances } from "@hype/db/lib/wallet";

import { BOT_TRADE_NOTE } from "../commerce/exchange";
import type { ClientSession, ObjectId } from "../commerce/types";
import { notify } from "../commerce/users";
import { TradebotError } from "./errors";
import {
	itemsRequired,
	itemsText,
	orderTerms,
	payoutText,
	walletText,
} from "./products";
import type { OrderLean, PaymentLean } from "./records";

/** Credit the order's fixed payout and write the player's exchange history row. */
export async function creditExchangeOrder(
	order: OrderLean,
	now: Date,
	session: ClientSession
): Promise<{ exchangeOrderId: ObjectId }> {
	const terms = orderTerms(order);
	const { payout, product } = terms;
	if (!Number.isSafeInteger(payout) || payout <= 0 || product === "plus") {
		throw new TradebotError(422, "INVALID_PAYOUT", "This order pays nothing");
	}
	const given = itemsText(terms.give, itemsRequired(terms));
	const [row] = await ExchangeOrderModel.create(
		[
			{
				amount: payout,
				date: now,
				handledAt: now,
				metalRefined: terms.refinedRequired,
				note: `${BOT_TRADE_NOTE}${given}`,
				status: "delivered",
				steamId: order.steamId,
				type: product === "credits" ? "Buy Credits" : "Buy Gems",
				userId: order.userId,
			},
		],
		{ session }
	);
	if (!row) {
		throw new Error("exchange order insert failed");
	}
	await credit(order.userId, product, payout, {
		meta: { keys: terms.keysRequired, refined: terms.refinedRequired },
		reason:
			product === "credits" ? "exchange.bot-credits" : "exchange.bot-gems",
		ref: { id: row._id, type: "ExchangeOrder" },
		session,
	});
	await notify(
		{
			message: `The bot received your ${given}. You got ${payoutText(terms)}.`,
			payload: { href: "/bank", orderId: String(order._id) },
			recipientId: order.userId,
			title: "Trade complete",
			type: "tradebot.fulfilled",
		},
		session
	);
	return { exchangeOrderId: row._id };
}

/** What a reversal took back, and what the player had already spent. */
export interface TakenBack {
	/** Not taken: the wallet never goes below 0, so staff review it. */
	owed: number;
	taken: number;
}

/** Tell every admin/root that a reversed bot trade left gems or credits owed. */
async function tellStaffOwed(
	payment: PaymentLean,
	owed: number,
	currency: "credits" | "gems",
	session: ClientSession
): Promise<void> {
	const staff = await UserModel.find(
		{ role: adminRoleQuery() },
		{ _id: 1 },
		{ session }
	)
		.limit(50)
		.lean<{ _id: ObjectId }[]>();
	for (const s of staff) {
		// biome-ignore lint/performance/noAwaitInLoops: writes share one transaction session
		await notify(
			{
				message: `Steam reversed bot trade ${payment.tradeOfferId}, but the player had already spent ${walletText(currency, owed)}. Their balance stays at 0; review it in Admin, Steam trade bot, Problem trades.`,
				payload: {
					href: "/admin/trade-bot/problem-trades?view=reversed",
					keyPaymentId: String(payment._id),
					owed,
					tradeOfferId: payment.tradeOfferId,
					userId: String(payment.userId),
				},
				recipientId: s._id,
				title: "Reversed trade: balance owed",
				type: "tradebot.reversal_owed",
			},
			session
		);
	}
}

/**
 * Take the paid gems or credits back, down to a zero balance. What was already
 * spent cannot be taken: it is written to the ledger as owed (a zero-change
 * line, so the history shows it), returned as `owed`, and staff are told.
 */
export async function takeBackPayout(
	payment: PaymentLean,
	session: ClientSession
): Promise<TakenBack> {
	const currency = payment.product === "credits" ? "credits" : "gems";
	const payout = Math.max(0, payment.payout ?? 0);
	const balances = await getBalances(payment.userId, session);
	const balance = balances?.[currency] ?? 0;
	const taken = Math.min(payout, balance);
	const owed = payout - taken;
	const ref = { refId: String(payment._id), refType: "KeyPayment" };
	if (taken > 0) {
		await debit(payment.userId, currency, taken, {
			meta: { tradeOfferId: payment.tradeOfferId },
			reason: "exchange.bot-reversed",
			ref: { id: payment._id, type: "KeyPayment" },
			session,
		});
	}
	if (owed > 0) {
		await LedgerEntryModel.create(
			[
				{
					balanceAfter: balance - taken,
					currency,
					delta: 0,
					meta: { owed, tradeOfferId: payment.tradeOfferId },
					reason: "exchange.bot-reversed-owed",
					...ref,
					userId: payment.userId,
				},
			],
			{ session }
		);
		await tellStaffOwed(payment, owed, currency, session);
	}
	return { owed, taken };
}

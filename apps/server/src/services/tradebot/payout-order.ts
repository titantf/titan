// A gem withdrawal the bot delivers: the stored order, and what it allows the
// bot to send. Shared by the bot's side (./payouts) and the staff's side
// (./payouts-admin).
import type {
	BotPayoutItem,
	BotPayoutOrder,
	BotPayoutState,
} from "@hype/contracts/bot-exchange";
import { tradeOfferPartner } from "@hype/contracts/tf2-trading/steam";
import { ExchangeOrderModel, ProfileModel } from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";

import type { StaffActor } from "../admin/logs";
import { SCRAP_PER_REFINED } from "../commerce/constants";
import { type ExchangeOrderLean, orderDate } from "../commerce/exchange";
import { isItemOrder, orderItems } from "../commerce/item-order";
import type { ClientSession, ObjectId } from "../commerce/types";
import { isFlagEnabledFresh } from "../core/flags";
import { itemsOpen, payoutsOpen, type TradebotConfig } from "./config";
import { TradebotError } from "./errors";

/** A claim without an offer id after this long needs a person. */
export const PAYOUT_SENDING_MAX_MS = 10 * 60_000;

/**
 * Steam finishes an accepted trade in minutes. One without an end after this
 * long needs a person (a trade that Steam holds is not counted).
 */
export const PAYOUT_NO_END_MS = 24 * 60 * 60_000;

interface PayoutLean {
	acceptedAt?: Date;
	activeAt?: Date;
	approvedAt: Date;
	approvedById: ObjectId;
	assetIds?: string[];
	claimedAt?: Date;
	offerIds?: string[];
	reason?: string;
	reversedAt?: Date;
	sentAt?: Date;
	state: BotPayoutState;
	steamWaitSince?: Date;
	steamWaitTriedAt?: Date;
	tradeId?: string;
	tradeOfferId?: string;
	tradeStatus?: number;
	verifiedAt?: Date;
	verifyTriedAt?: Date;
}

export type PayoutOrderLean = Omit<ExchangeOrderLean, "payout"> & {
	payout?: PayoutLean | null;
	steamId?: string;
};

/**
 * The bot asks every minute while it runs and may send. After this long without
 * a try it is something else that holds the line up, not Steam.
 */
export const STEAM_TRY_MAX_AGE_MS = 10 * 60_000;

/** Since when Steam does not answer about an order the bot keeps trying. */
export const steamWaitSince = (
	payout: PayoutLean | null | undefined,
	now: Date
): Date | null =>
	payout?.steamWaitSince &&
	payout.steamWaitTriedAt &&
	now.getTime() - payout.steamWaitTriedAt.getTime() < STEAM_TRY_MAX_AGE_MS
		? payout.steamWaitSince
		: null;

/** Filter: the player accepted long ago, and Steam shows no end of the trade. */
export const withoutEnd = (now: Date) => ({
	"payout.acceptedAt": { $lte: new Date(now.getTime() - PAYOUT_NO_END_MS) },
	"payout.state": "sent" as const,
});

/** The same rule for one order that was read: when the player accepted, or null. */
export const noEndSince = (
	payout: PayoutLean | null | undefined,
	now: Date
): Date | null =>
	payout?.state === "sent" &&
	payout.acceptedAt &&
	now.getTime() - payout.acceptedAt.getTime() >= PAYOUT_NO_END_MS
		? payout.acceptedAt
		: null;

/** A withdrawal nobody has finished yet. */
export const WITHDRAWAL = { status: "pending", type: "Withdraw Gems" } as const;

/**
 * Withdrawals of picked items go only to a bot that asks for them: one that
 * does not know them yet would read them as metal.
 */
export const kindFilter = (items: boolean): Record<string, unknown> =>
	items ? {} : { "items.assetId": { $exists: false } };

/** What an order is worth in refined; a part of one for picked items. */
export const orderValue = (order: Pick<PayoutOrderLean, "amount">): number =>
	order.amount / SCRAP_PER_REFINED;

/** The bot's words for an order: whole refined, or the exact copies. */
export function payoutContent(
	order: PayoutOrderLean
): Pick<BotPayoutOrder, "items" | "refined"> {
	return isItemOrder(order)
		? { items: orderItems(order).map(botItem), refined: 0 }
		: { refined: orderValue(order) };
}

const botItem = (item: {
	assetId: string;
	marketName?: string;
}): BotPayoutItem => ({ assetId: item.assetId, name: item.marketName ?? "" });

/** Copies held for open item withdrawals: metal is never paid with them. */
export async function reservedAssetIds(): Promise<string[]> {
	const orders = await ExchangeOrderModel.find(
		{ "items.assetId": { $gt: "" }, status: { $in: ["pending", "failed"] } },
		{ "items.assetId": 1 }
	).lean<{ items: { assetId: string }[] }[]>();
	return orders.flatMap((order) => order.items.map((item) => item.assetId));
}

export const conflict = (code: string, message: string) =>
	new TradebotError(409, code, message);

/** Placed by this staff member. */
export const isOwn = (
	order: Pick<PayoutOrderLean, "userId">,
	staffId: StaffActor["id"] | undefined
): boolean => String(order.userId) === String(staffId);

/** 403: nobody lets their own withdrawal go out, by the bot or by hand. */
export function assertNotOwn(
	orders: Pick<PayoutOrderLean, "userId">[],
	staffId: StaffActor["id"]
): void {
	if (orders.some((order) => isOwn(order, staffId))) {
		throw new TradebotError(
			403,
			"PAYOUT_OWN",
			"Another admin has to handle your own withdrawal"
		);
	}
}

export const payoutMessage = (orderId: string): string =>
	`titan.tf withdrawal ${orderId}`;

/**
 * The bot may take and send withdrawals: the server is set up for it, the
 * start date has passed, and staff left the `botWithdrawals` switch on
 * (/admin/flags; read past the cache, so off works at once). Offers that were
 * already sent are followed to their end whatever this says.
 */
export const sendingAllowed = async (
	config: TradebotConfig,
	now: Date
): Promise<boolean> =>
	payoutsOpen(config, now) && (await isFlagEnabledFresh("botWithdrawals"));

/** Players may order picked TF2 items: sending is allowed, and items are on. */
export const itemOrdersOpen = async (
	config: TradebotConfig,
	now: Date
): Promise<boolean> => itemsOpen(config) && (await sendingAllowed(config, now));

export async function assertOpen(
	config: TradebotConfig,
	now: Date
): Promise<void> {
	if (!(await sendingAllowed(config, now))) {
		throw new TradebotError(
			503,
			"PAYOUTS_OFF",
			"The bot does not send withdrawals yet. Deliver them by hand."
		);
	}
}

/**
 * What the order allows the bot to send, checked again at approval and at the
 * claim: whole refined or the picked copies, under the limit, to the account
 * that asked for it.
 */
export async function payoutTarget(
	order: PayoutOrderLean,
	config: TradebotConfig,
	session: ClientSession
): Promise<BotPayoutOrder> {
	const refined = orderValue(order);
	const wholeRefined = Number.isSafeInteger(refined) && refined >= 1;
	if (!(isItemOrder(order) || wholeRefined)) {
		throw conflict("PAYOUT_AMOUNT", "This is not a whole number of refined");
	}
	if (refined > config.payouts.maxRefined) {
		throw conflict(
			"PAYOUT_TOO_LARGE",
			`The bot sends at most ${config.payouts.maxRefined} refined at once. Deliver this one by hand.`
		);
	}
	const profile = await ProfileModel.findOne(
		{ userId: order.userId },
		"steamId tradeUrl",
		{ session }
	).lean<{ steamId?: string; tradeUrl?: string }>();
	const tradeUrl = profile?.tradeUrl?.trim() ?? "";
	const partner = tradeOfferPartner(tradeUrl);
	const steamId = partner ? tryToSteamId64(partner) : null;
	const token = new URLSearchParams(tradeUrl.split("?")[1]).get("token");
	if (
		!(steamId && token) ||
		steamId !== order.steamId ||
		steamId !== profile?.steamId
	) {
		throw conflict(
			"PAYOUT_TRADE_URL",
			"The player's trade link is missing or belongs to another Steam account"
		);
	}
	const orderId = String(order._id);
	return {
		...payoutContent(order),
		message: payoutMessage(orderId),
		orderId,
		since: orderDate(order).toISOString(),
		steamId,
		token,
	};
}

export const findOrder = async (
	orderId: string,
	session?: ClientSession
): Promise<PayoutOrderLean> => {
	const order = await ExchangeOrderModel.findOne(
		{ _id: orderId, type: WITHDRAWAL.type },
		null,
		{ session }
	).lean<PayoutOrderLean>();
	if (!order) {
		throw new TradebotError(404, "PAYOUT_NOT_FOUND", "Withdrawal not found");
	}
	return order;
};

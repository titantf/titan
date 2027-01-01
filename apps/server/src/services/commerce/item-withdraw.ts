// Withdraw gems as picked TF2 items (titantf/titan#524). The exact copies are
// held and the gems taken in one transaction, once: a unique index lets one
// open order hold a copy, so two players never get the same one. From there
// the order goes the way of every withdrawal: staff hand it to the bot, the
// requirements are checked again before the offer, and gems come back when the
// items never left.
import type { WithdrawItemsRequest } from "@hype/contracts/item-withdrawals";
import { QUALITY_IDS } from "@hype/contracts/tf2-trading/item-spec";
import { ExchangeOrderModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { debit } from "@hype/db/lib/wallet";

import type { TradebotConfig } from "../tradebot/config";
import { SCRAP_PER_REFINED } from "./constants";
import { CommerceError, isDuplicateKey, wrapError } from "./errors";
import {
	type ExchangeOrderLean,
	orderOnce,
	type SerializedOrder,
	serializeOrder,
} from "./exchange";
import { alertExchangeOrder } from "./exchange-alert";
import { type OrderItemLean, orderItems } from "./item-order";
import {
	freeCopies,
	lockCardStock,
	readBotItems,
	type StockCopy,
} from "./item-stock";
import { assertTradeUrl } from "./trade-url";
import type { ClientSession, ObjectId } from "./types";
import { getProfileByUserId } from "./users";
import { assertMayWithdraw, readSteamBans } from "./withdrawal-rules";

type Lines = WithdrawItemsRequest["items"];

/** Another order may take a copy between the read and the write. */
const MAX_TRIES = 3;
/** Prices are sums of scrap with halves and medians: two decimals are enough. */
const CENTS = 100;

export interface ItemWithdrawal {
	/** The player's gems after it; null when the stored order is repeated. */
	gems: number | null;
	order: SerializedOrder;
	replayed: boolean;
}

/** The stored order holds exactly these lines. */
function sameItems(order: ExchangeOrderLean, lines: Lines): boolean {
	const counts = new Map<string, number>();
	for (const { key } of orderItems(order)) {
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return (
		order.type === "Withdraw Gems" &&
		counts.size === lines.length &&
		lines.every(({ key, quantity }) => counts.get(key) === quantity)
	);
}

const itemsTaken = (key: string, available: number) =>
	new CommerceError(
		409,
		"ITEMS_TAKEN",
		"Someone else just took one of these items. Nothing was charged.",
		{ details: { available, key } }
	);

/** Free copies for every line, or 409 naming the line that has too few. */
function pickCopies(free: readonly StockCopy[], lines: Lines): StockCopy[] {
	return lines.flatMap(({ key, quantity }) => {
		const copies = free.filter((copy) => copy.key === key);
		if (copies.length < quantity) {
			throw itemsTaken(key, copies.length);
		}
		return copies.slice(0, quantity);
	});
}

const storedItem = (copy: StockCopy): OrderItemLean => ({
	assetId: copy.assetId,
	classes: copy.item.classes,
	gems: copy.gems,
	iconUrl: copy.item.iconUrl,
	key: copy.key,
	marketName: copy.marketName,
	name: copy.item.name,
	quality: QUALITY_IDS[copy.item.spec.quality ?? "unique"],
	scrap: copy.scrap,
});

/** What the picked copies cost now, refused when it is more than was shown. */
function priceOf(
	copies: readonly StockCopy[],
	shown: number,
	maxRefined: number
): { gems: number; scrap: number } {
	const gems = copies.reduce((sum, copy) => sum + copy.gems, 0);
	const scrap =
		Math.round(copies.reduce((sum, copy) => sum + copy.scrap, 0) * CENTS) /
		CENTS;
	if (scrap > maxRefined * SCRAP_PER_REFINED) {
		throw new CommerceError(
			400,
			"ORDER_TOO_LARGE",
			`One withdrawal can hold items worth up to ${maxRefined} refined.`,
			{ details: { maxRefined } }
		);
	}
	if (gems > shown) {
		throw new CommerceError(
			409,
			"PRICE_CHANGED",
			`The price changed to ${gems.toLocaleString("en-US")} gems. Nothing was charged.`,
			{ details: { currency: "gems", price: gems } }
		);
	}
	return { gems, scrap };
}

interface Placing {
	copies: StockCopy[];
	idempotencyKey: string;
	maxRefined: number;
	request: WithdrawItemsRequest;
	steamBans: Awaited<ReturnType<typeof readSteamBans>>;
	userId: string | ObjectId;
}

async function place(
	{ copies, idempotencyKey, maxRefined, request, steamBans, userId }: Placing,
	session: ClientSession
): Promise<ItemWithdrawal> {
	const profile = await getProfileByUserId(userId, session);
	const picked = pickCopies(await freeCopies(copies, session), request.items);
	await lockCardStock(picked, session);
	const price = priceOf(picked, request.total, maxRefined);
	await assertMayWithdraw(
		{ gems: price.gems, refined: price.scrap / SCRAP_PER_REFINED, userId },
		steamBans,
		session
	);
	// Second: without a Steam account no trade URL could be right.
	assertTradeUrl(profile);
	const [order] = await ExchangeOrderModel.create(
		[
			{
				amount: price.scrap,
				gemsSpent: price.gems,
				// The debit below takes them all from there, or undoes the order.
				gemsWithdrawable: price.gems,
				idempotencyKey,
				items: picked.map(storedItem),
				status: "pending",
				steamId: profile.steamId,
				type: "Withdraw Gems",
				userId,
			},
		],
		{ session }
	);
	if (!order) {
		throw new Error("order insert failed");
	}
	const gems = await debit(userId, "gems", price.gems, {
		reason: "exchange.withdraw",
		ref: { id: order._id, type: "ExchangeOrder" },
		session,
	});
	return {
		gems,
		order: serializeOrder(order.toObject()),
		replayed: false,
	};
}

/** The unique index on held copies refused the order, not the request's key. */
const isCopyTaken = (error: unknown): boolean =>
	isDuplicateKey(error) &&
	"items.assetId" in
		((error as { keyPattern?: Record<string, unknown> }).keyPattern ?? {});

async function placeOnce(placing: Placing, tries = 1): Promise<ItemWithdrawal> {
	try {
		return await withTransaction((session) => place(placing, session));
	} catch (error) {
		if (!isCopyTaken(error)) {
			throw error;
		}
		if (tries >= MAX_TRIES) {
			throw wrapError(
				error,
				409,
				"ITEMS_TAKEN",
				"Someone else just took one of these items. Nothing was charged."
			);
		}
		return await placeOnce(placing, tries + 1);
	}
}

/**
 * POST /exchange/withdraw-items. Takes an order only while the bot delivers;
 * the server decides copies and price, and never charges more than was shown.
 */
export function withdrawItems(
	config: TradebotConfig,
	userId: string | ObjectId,
	request: WithdrawItemsRequest,
	idempotencyKey: string
): Promise<ItemWithdrawal> {
	return orderOnce<ItemWithdrawal>(
		userId,
		{
			key: idempotencyKey,
			matches: (order) => sameItems(order, request.items),
		},
		async () => {
			const { copies, delivery, readable } = await readBotItems(config);
			if (delivery !== "open") {
				throw new CommerceError(
					503,
					"ITEM_DELIVERY_CLOSED",
					delivery === "off"
						? "The bot does not deliver items yet."
						: "The bot is offline right now. Try again in a few minutes."
				);
			}
			if (!readable) {
				throw new CommerceError(
					503,
					"STOCK_UNAVAILABLE",
					"Steam does not answer right now, so the bot's items can't be checked. Try again in a few minutes."
				);
			}
			const placed = await placeOnce({
				copies,
				idempotencyKey,
				maxRefined: config.payouts.maxRefined,
				request,
				// May ask Steam, so before the transaction.
				steamBans: await readSteamBans(userId),
				userId,
			});
			// Committed: staff look at it and hand it to the bot.
			alertExchangeOrder(placed.order);
			return placed;
		},
		(order) => ({ gems: null, order: serializeOrder(order), replayed: true })
	);
}

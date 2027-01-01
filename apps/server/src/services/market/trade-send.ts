// Sending a trade offer (legacy trade_offer / trade_item: send_offer.php).
// Nothing is held: the partner accepts later (./trades.ts), and the swap
// checks ownership and balances again inside its transaction.
import { isDomainError } from "@hype/contracts/errors";
import { TRADE_MAX_ITEMS_PER_SIDE } from "@hype/contracts/market";
import {
	CREDITS_FOR_GEMS_MESSAGE,
	tradesCreditsForGems,
} from "@hype/contracts/market-limits";
import { InventoryItemModel, TradeItemModel, TradeOfferModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { getBalances } from "@hype/db/lib/wallet";
import { Effect } from "effect";

import { fromPromise, tryFromPromise } from "../../lib/effect/promise";
import { runPromise } from "../../lib/effect/runtime";
import { now, transaction } from "../../lib/effect/services";
import { emailTradeOffer } from "../email/triggers";
import { brokenMessage, ITEM_BROKEN, isBroken } from "../inventory/broken";
import { ITEM_STACK, isStack, stackMessage } from "../inventory/old-stack";
import { blockRefusal } from "../social/block-checks";

import {
	type Actor,
	isMarketError,
	marketFail,
	type ObjectId,
	type Session,
	toObjectId,
} from "./common";
import { assertCopiesMayLeave } from "./item-hold";
import type { ItemMove } from "./tradable";
import { AGREED_FIELDS, type AgreedRead, agreedOn } from "./trade-agreed";
import { notifyTrade } from "./trade-notify";
import { assertPostOfferRoom, resolveOfferPartner } from "./trade-post-offers";
import { tradeTaxPercent } from "./trade-tax";
import { transferAllowedEffect } from "./transfer-guard";

export interface SendOfferInput {
	/** Sent as a gift (#1351): asks for nothing back. */
	gift?: boolean;
	message: string;
	myCredits: number;
	myGems: number;
	myItems: string[];
	partner: string;
	/** Trade post the offer is made from (set only by the post offer route). */
	postId?: string;
	secret: string;
	/** The trade tax the sender saw (#147); nothing = no tax. */
	taxPercent?: number;
	theirCredits: number;
	theirGems: number;
	theirItems: string[];
}

/** The rows of `ids`, or why they cannot change owner now. Live trades ask it too. */
export const ownedItems = Effect.fnUntraced(function* (
	ids: string[],
	ownerId: ObjectId,
	move: ItemMove,
	actorId: ObjectId,
	session?: Session
) {
	if (ids.length === 0) {
		return [];
	}
	const rows = yield* fromPromise(() =>
		InventoryItemModel.find(
			{ _id: { $in: ids.map(toObjectId) }, userId: ownerId },
			{
				...AGREED_FIELDS,
				heldUntil: 1,
				itemId: 1,
				quantity: 1,
				serial: 1,
				"weapon.brokenAt": 1,
			},
			{ session }
		).lean()
	);
	if (rows.length !== ids.length) {
		return yield* marketFail(
			409,
			"ITEM_UNAVAILABLE",
			"One or more of the items in the trade offer is no longer available. Please try again."
		);
	}
	if (rows.some(isBroken)) {
		return yield* marketFail(409, ITEM_BROKEN, brokenMessage("traded"));
	}
	const stack = rows.find(isStack);
	if (stack) {
		return yield* marketFail(409, ITEM_STACK, stackMessage(stack, "traded"));
	}
	// Asked again when the offer is accepted (the item gateway).
	yield* tryFromPromise(
		() => assertCopiesMayLeave(rows, { actorId, move, ownerId }, session),
		isDomainError
	);
	return rows;
});

function validateOfferShape(
	input: SendOfferInput,
	myItems: string[],
	theirItems: string[]
) {
	if (
		myItems.length > TRADE_MAX_ITEMS_PER_SIDE ||
		theirItems.length > TRADE_MAX_ITEMS_PER_SIDE
	) {
		return marketFail(
			400,
			"TOO_MANY_ITEMS",
			`At most ${TRADE_MAX_ITEMS_PER_SIDE} items per side.`
		);
	}
	const amounts = [
		input.myCredits,
		input.myGems,
		input.theirCredits,
		input.theirGems,
	];
	if (amounts.some((n) => !Number.isSafeInteger(n) || n < 0)) {
		return marketFail(400, "INVALID_AMOUNT", "Invalid amount.");
	}
	if (
		myItems.length + theirItems.length === 0 &&
		amounts.every((n) => n === 0)
	) {
		return marketFail(400, "EMPTY", "Both sides of the trade are empty.");
	}
	if (tradesCreditsForGems(input)) {
		return marketFail(400, "CREDITS_FOR_GEMS", CREDITS_FOR_GEMS_MESSAGE);
	}
	return Effect.void;
}

/**
 * send_offer.php: create a trade offer (validated, nothing escrowed, like
 * legacy). `requestId` (the request's Idempotency-Key) makes the send happen
 * once per sender: a retry returns the first offer's id.
 */
export const sendOfferEffect = Effect.fn("market.sendOffer")(function* (
	actor: Actor,
	input: SendOfferInput,
	requestId?: string
) {
	const senderOid = toObjectId(actor.userId);
	const sentBefore = requestId
		? fromPromise(() =>
				TradeOfferModel.findOne(
					{ requestId, senderId: senderOid },
					{ _id: 1 }
				).lean<{ _id: ObjectId }>()
			)
		: Effect.succeed(null);
	const stored = yield* sentBefore;
	if (stored) {
		return { id: String(stored._id) };
	}
	return yield* createOffer(actor, input, requestId).pipe(
		Effect.catchDefect((defect) =>
			isDuplicateKeyError(defect)
				? Effect.flatMap(sentBefore, (raced) =>
						raced
							? Effect.succeed({ id: String(raced._id) })
							: Effect.die(defect)
					)
				: Effect.die(defect)
		)
	);
});

export const sendOffer = (
	actor: Actor,
	input: SendOfferInput,
	requestId?: string
) => runPromise(sendOfferEffect(actor, input, requestId));

const createOffer = Effect.fnUntraced(function* (
	actor: Actor,
	input: SendOfferInput,
	requestId: string | undefined
) {
	const check = yield* tryFromPromise(
		() => resolveOfferPartner(actor, input),
		isMarketError
	);
	const partnerId = check.profile.userId;
	const senderId = toObjectId(actor.userId);
	// No offers across a block, either way (#216).
	const blocked = yield* fromPromise(() => blockRefusal(senderId, partnerId));
	if (blocked) {
		return yield* marketFail(403, "BLOCKED", blocked);
	}
	const myItems = [...new Set(input.myItems)];
	const theirItems = [...new Set(input.theirItems)];
	yield* validateOfferShape(input, myItems, theirItems);
	if (
		input.gift &&
		(myItems.length === 0 ||
			theirItems.length > 0 ||
			input.theirCredits > 0 ||
			input.theirGems > 0)
	) {
		return yield* marketFail(
			400,
			"BAD_GIFT",
			"A gift gives at least one item and asks for nothing back."
		);
	}
	const [mine, theirs] = yield* Effect.all(
		[
			fromPromise(() => getBalances(senderId)),
			fromPromise(() => getBalances(partnerId)),
		],
		{ concurrency: "unbounded" }
	);
	if (
		(mine?.credits ?? 0) < input.myCredits ||
		(mine?.gems ?? 0) < input.myGems ||
		(theirs?.credits ?? 0) < input.theirCredits ||
		(theirs?.gems ?? 0) < input.theirGems
	) {
		return yield* marketFail(
			400,
			"INSUFFICIENT",
			"One or more sides of the trade no longer have enough money or gems. Please try again."
		);
	}
	const sent = yield* transaction((session) =>
		Effect.gen(function* () {
			const createdAt = yield* now;
			// Neither side may be banned, at the moment the offer is made.
			yield* transferAllowedEffect({
				actor,
				creditsFrom: input.myCredits > 0 ? [actor] : [],
				kind: "trade",
				now: createdAt,
				receivers: [{ steamId: check.profile.steamId, userId: partnerId }],
				session,
			});
			const { postId } = input;
			if (postId) {
				yield* tryFromPromise(
					() =>
						assertPostOfferRoom(
							postId,
							{ partnerId, senderId },
							requestId,
							session
						),
					isMarketError
				);
			}
			// The offer keeps this percent. A sender who asks for credits or gems
			// pays it, so they must have seen the same number.
			const taxPercent = yield* fromPromise(() => tradeTaxPercent(session));
			if (
				(input.theirCredits > 0 || input.theirGems > 0) &&
				taxPercent !== (input.taxPercent ?? 0)
			) {
				return yield* marketFail(
					409,
					"TRADE_TAX_CHANGED",
					`The trade tax is ${taxPercent}% now. Check what you get and send the offer again.`
				);
			}
			// Sequential: operations on one transaction session must not overlap.
			const move = input.gift ? "gift" : "trade";
			const myRows = yield* ownedItems(
				myItems,
				senderId,
				move,
				senderId,
				session
			);
			const theirRows = yield* ownedItems(
				theirItems,
				partnerId,
				"trade",
				senderId,
				session
			);
			const [offer] = yield* fromPromise(() =>
				TradeOfferModel.create(
					[
						{
							gems: input.myGems,
							...(input.gift ? { gift: true } : {}),
							message: input.message,
							money: input.myCredits,
							partnerGems: input.theirGems,
							partnerId,
							partnerMoney: input.theirCredits,
							partnerSteamId: check.profile.steamId,
							...(input.postId ? { postId: input.postId } : {}),
							...(requestId ? { requestId } : {}),
							senderId,
							senderSteamId: actor.steamId ?? undefined,
							taxPercent,
						},
					],
					{ session }
				)
			);
			if (!offer) {
				return yield* Effect.die(new Error("Trade offer insert failed"));
			}
			const side = (
				rows: (AgreedRead & {
					_id: ObjectId;
					itemId: ObjectId;
					serial?: number | null;
				})[],
				ownerId: ObjectId,
				ownerSteamId: string | undefined
			) =>
				rows.map((r) => ({
					agreed: agreedOn(r),
					createdAt,
					inventoryItemId: r._id,
					itemId: r.itemId,
					ownerId,
					ownerSteamId,
					...(r.serial ? { serial: r.serial } : {}),
					tradeId: offer._id,
				}));
			yield* fromPromise(() =>
				TradeItemModel.insertMany(
					[
						...side(myRows, senderId, actor.steamId ?? undefined),
						...side(theirRows, partnerId, check.profile.steamId),
					],
					{ session }
				)
			);
			yield* notifyTrade(
				offer,
				[partnerId],
				"trade.received",
				`${actor.name} has sent you a trade offer.`,
				session,
				senderId
			);
			return { id: String(offer._id) };
		})
	);
	// Committed: show the partner the offer by email too (fire and forget).
	emailTradeOffer(sent.id);
	return sent;
});

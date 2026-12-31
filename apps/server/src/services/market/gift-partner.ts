// "Send" (the exchange page) is a trade offer that asks for nothing. Normally
// an offer needs the partner's trade URL secret, or their choice of who can
// send offers lets the sender in (./offer-rules.ts). A player may switch on "Let
// anyone send me gifts" (`Profile.settings.openGifts`, off by default): then
// an offer whose other side is EMPTY may be opened by anyone. An offer that
// requests anything (items, credits or gems) never gets in by this setting.
// A gift that holds only items of the receiver's wishlist, or what a friend
// misses in the collection book, opens too, unless they closed their trade
// offers (../wishlist/offers.ts, #4987).
// Either way the receiver must still accept before anything moves.
import type { GiftSetting } from "@hype/contracts/exchange-hub";
import { type mongoose, ProfileModel } from "@hype/db";

import { takesCopies } from "../wishlist/offers";
import { type Id, isObjectIdString, MarketError } from "./common";
import { checkPartner, requireTradablePartner } from "./trade-partner";

/** The parts of an offer that decide whether it is a gift. */
export interface OfferAsk {
	partner: string;
	secret: string;
	theirCredits: number;
	theirGems: number;
	theirItems: string[];
}

/** An offer about to be created, with what the sender gives. */
interface OfferInput extends OfferAsk {
	myCredits: number;
	myGems: number;
	myItems: string[];
}

/** Nothing is requested from the other side. */
export const isGiftOnly = (offer: OfferAsk): boolean =>
	offer.theirItems.length === 0 &&
	offer.theirCredits === 0 &&
	offer.theirGems === 0;

/** Only items the receiver asked for, from who may give them. */
const isWishGift = async (
	offer: OfferInput,
	ownerId: mongoose.Types.ObjectId,
	senderId: string
): Promise<boolean> =>
	offer.myCredits === 0 &&
	offer.myGems === 0 &&
	(await takesCopies(ownerId, senderId, offer.myItems));

/**
 * Resolve the partner of an offer about to be created. Same answer and
 * errors as `requireTradablePartner`, except that a gift-only offer to a
 * player with open gifts passes without a matching secret (and although
 * their inventory is private: a gift shows nothing of it), and so does one
 * with only items they asked for.
 */
export async function requireOfferPartner(offer: OfferInput, viewerId: Id) {
	if (isGiftOnly(offer)) {
		const check = await checkPartner(offer.partner, offer.secret, viewerId);
		if (
			check &&
			check.status !== "self" &&
			(check.status === "ok" ||
				check.profile.settings?.openGifts === true ||
				(await isWishGift(offer, check.profile.userId, String(viewerId))))
		) {
			return { ...check, status: "ok" as const };
		}
	}
	return await requireTradablePartner(offer.partner, offer.secret, viewerId);
}

/** The caller's own setting. */
export async function getGiftSetting(userId: Id): Promise<GiftSetting> {
	const profile = await ProfileModel.findOne(
		{ userId },
		{ "settings.openGifts": 1 }
	).lean<{ settings?: { openGifts?: boolean } }>();
	return { openGifts: profile?.settings?.openGifts === true };
}

/** Set the caller's own setting to an explicit state (retry-safe). */
export async function setGiftSetting(
	userId: Id,
	openGifts: boolean
): Promise<GiftSetting> {
	const res = await ProfileModel.updateOne(
		{ userId },
		{ $set: { "settings.openGifts": openGifts } }
	);
	if (res.matchedCount === 0) {
		throw new MarketError(404, "PROFILE_NOT_FOUND", "Profile not found.");
	}
	return { openGifts };
}

/**
 * Whether `userId` accepts gifts from anyone (the Send flow asks before it
 * asks the sender for a trade link). Says nothing else about the player.
 */
export async function acceptsOpenGifts(userId: string): Promise<GiftSetting> {
	if (!isObjectIdString(userId)) {
		throw new MarketError(
			404,
			"PARTNER_NOT_FOUND",
			"This player does not exist."
		);
	}
	const profile = await ProfileModel.findOne(
		{ userId },
		{ "settings.openGifts": 1 }
	).lean<{ settings?: { openGifts?: boolean } }>();
	if (!profile) {
		throw new MarketError(
			404,
			"PARTNER_NOT_FOUND",
			"This player does not exist."
		);
	}
	return { openGifts: profile.settings?.openGifts === true };
}

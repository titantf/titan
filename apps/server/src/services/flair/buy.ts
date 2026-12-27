// Buying flair: only `shop` items (`source.kind === "shop"` on the catalogue
// entry) are sold, for their price in credits. The price comes from the
// catalogue (code), never from the request. The debit and the unlock are one
// transaction, so a player never pays without owning the item or owns it
// without paying. The route sends an Idempotency-Key; a retry with the same
// key answers the first purchase again instead of charging twice. The bought
// look then becomes an inventory item (../inventory/site-unlocks.ts), so a
// player who sold their copy may buy it here again.
import type { FlairBuyResult } from "@hype/contracts/flair";
import { findFlairItem, flairPriceCents } from "@hype/contracts/flair-catalog";
import { FlairUnlockModel, mongoose, ProfileModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
import { debit } from "@hype/db/lib/wallet";

import { takeLookSaleRules } from "../commerce/look-sale-rules";
import {
	FlairError,
	flairAlreadyOwned,
	flairNotForSale,
	flairNotFound,
} from "./errors";
import { ownsFlair } from "./ownership";

/** Ledger reason of a purchase: names the item (`flair.buy:hat-party`). */
export const buyReason = (itemId: string) => `flair.buy:${itemId}`;

interface UnlockDoc {
	itemId: string;
	priceCents?: number | null;
	requestId?: string | null;
}

async function profileOf(
	steamId: string
): Promise<{ credits: number; userId: mongoose.Types.ObjectId }> {
	const p = await ProfileModel.findOne(
		{ steamId },
		{ credits: 1, userId: 1 }
	).lean<{ credits?: number; userId?: mongoose.Types.ObjectId }>();
	if (!p?.userId) {
		throw new FlairError(404, "PROFILE_NOT_FOUND", "No profile");
	}
	return { credits: p.credits ?? 0, userId: p.userId };
}

/** A replay of this request, 409 FLAIR_ALREADY_OWNED, or null: not owned. */
async function settleExisting(
	steamId: string,
	itemId: string,
	requestId: string
): Promise<FlairBuyResult | null> {
	const existing = await FlairUnlockModel.findOne({
		itemId,
		steamId,
	}).lean<UnlockDoc>();
	if (existing?.requestId && existing.requestId === requestId) {
		return {
			credits: (await profileOf(steamId)).credits,
			itemId,
			priceCents: existing.priceCents ?? 0,
			replayed: true,
		};
	}
	if (await ownsFlair(steamId, itemId)) {
		throw flairAlreadyOwned();
	}
	return null;
}

/**
 * Spend the item's shop price in credits and own it. Unknown item: 404
 * FLAIR_NOT_FOUND. Earned or season item: 400 FLAIR_NOT_FOR_SALE. Already
 * owned: 409 FLAIR_ALREADY_OWNED (a retry of the same request replays it).
 * Outside its sale dates, Titan+ only or sold out: refused as in the shop
 * (../commerce/sale-rules.ts). Not enough credits: the wallet's
 * INSUFFICIENT_FUNDS. Nothing is written on any refusal.
 */
export async function buyFlair(
	steamId: string,
	itemId: string,
	requestId: string
): Promise<FlairBuyResult> {
	const item = findFlairItem(itemId);
	if (!item) {
		throw flairNotFound(itemId);
	}
	const price = flairPriceCents(item);
	if (price === null) {
		throw flairNotForSale();
	}
	const settled = await settleExisting(steamId, item.id, requestId);
	if (settled) {
		return settled;
	}
	const { userId } = await profileOf(steamId);
	try {
		return await withTransaction(async (session) => {
			if (await ownsFlair(steamId, item.id, session)) {
				throw flairAlreadyOwned();
			}
			await takeLookSaleRules(
				userId,
				{ id: item.id, source: "flair" },
				session
			);
			// The unlock of a copy since sold or traded makes room for this one.
			await FlairUnlockModel.deleteOne(
				{ itemId: item.id, itemisedAt: { $ne: null }, steamId },
				{ session }
			);
			const unlockId = new mongoose.Types.ObjectId();
			const credits = await debit(userId, "credits", price, {
				meta: { itemId: item.id, name: item.name, requestId },
				reason: buyReason(item.id),
				ref: { id: unlockId, type: "FlairUnlock" },
				session,
			});
			await FlairUnlockModel.create(
				[
					{
						_id: unlockId,
						itemId: item.id,
						priceCents: price,
						requestId,
						source: "shop",
						steamId,
					},
				],
				{ session }
			);
			return { credits, itemId: item.id, priceCents: price, replayed: false };
		});
	} catch (error) {
		// Two purchases at once: the other one owns the row now (a duplicate
		// key, or its committed row seen above). The same request replays it.
		if (
			isDuplicateKeyError(error) ||
			(error instanceof FlairError && error.code === "FLAIR_ALREADY_OWNED")
		) {
			const again = await settleExisting(steamId, item.id, requestId);
			if (again) {
				return again;
			}
		}
		throw error;
	}
}

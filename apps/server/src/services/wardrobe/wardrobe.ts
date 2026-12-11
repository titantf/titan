// The Wardrobe: avatar cosmetics bought with credits. The catalogue is code
// (`@hype/contracts/wardrobe-catalog`, the single source of ids and prices);
// this service owns what a player has unlocked and the item they pinned as
// their goal.
//
// An unlock runs in one transaction: the credit debit (`$gte`-guarded wallet
// op, the same one the shop uses, ledger ref = the unlock id) and the
// `wardrobe_unlocks` row, unique on (userId, itemId). An owned item is never
// charged again; a retry with the request's Idempotency-Key replays the
// stored unlock instead of failing.
import type {
	WardrobeItem,
	WardrobeItemDto,
	WardrobeResponse,
	WardrobeUnlockResult,
} from "@hype/contracts/wardrobe";
import {
	CREDIT_CENTS_PER_HOUR,
	findWardrobeItem,
	HOURS,
	priceCents,
	WARDROBE,
} from "@hype/contracts/wardrobe";
import {
	mongoose,
	ProfileModel,
	WardrobeGoalModel,
	WardrobeUnlockModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
import { debit } from "@hype/db/lib/wallet";

import { alreadyOwned, itemNotFound, WardrobeError } from "./errors";

export type Id = string | mongoose.Types.ObjectId;

/** Ledger reason of an unlock: names the item (`wardrobe.unlock:stance-1`). */
export const unlockReason = (itemId: string) => `wardrobe.unlock:${itemId}`;

export function toWardrobeItemDto(item: WardrobeItem): WardrobeItemDto {
	return {
		blurb: item.blurb,
		clip: item.clip ?? null,
		hours: HOURS[item.kind],
		id: item.id,
		image: item.image,
		kind: item.kind,
		name: item.name,
		priceCents: priceCents(item),
	};
}

function requireItem(itemId: string): WardrobeItem {
	const item = findWardrobeItem(itemId);
	if (!item) {
		throw itemNotFound(itemId);
	}
	return item;
}

/** Owned item ids of a player, in catalogue order. */
export async function ownedItemIds(userId: Id): Promise<string[]> {
	const rows = await WardrobeUnlockModel.find({ userId }, { itemId: 1 }).lean<
		{ itemId: string }[]
	>();
	const owned = new Set(rows.map((r) => r.itemId));
	return WARDROBE.filter((i) => owned.has(i.id)).map((i) => i.id);
}

/** The pinned goal, or null (also when the stored id left the catalogue). */
export async function getGoal(userId: Id): Promise<string | null> {
	const doc = await WardrobeGoalModel.findOne({ userId }, { itemId: 1 }).lean<{
		itemId: string;
	}>();
	return doc && findWardrobeItem(doc.itemId) ? doc.itemId : null;
}

/** `GET /api/wardrobe`: the catalogue, plus owned ids and goal when signed in. */
export async function getWardrobe(
	userId: Id | null
): Promise<WardrobeResponse> {
	const items = WARDROBE.map(toWardrobeItemDto);
	if (!userId) {
		return {
			creditCentsPerHour: CREDIT_CENTS_PER_HOUR,
			goal: null,
			items,
			owned: null,
		};
	}
	const [owned, goal] = await Promise.all([
		ownedItemIds(userId),
		getGoal(userId),
	]);
	return { creditCentsPerHour: CREDIT_CENTS_PER_HOUR, goal, items, owned };
}

interface UnlockDoc {
	_id: mongoose.Types.ObjectId;
	itemId: string;
	priceCents: number;
	requestId?: string | null;
}

async function creditsOf(userId: Id): Promise<number> {
	const p = await ProfileModel.findOne({ userId }, { credits: 1 }).lean<{
		credits?: number;
	}>();
	return p?.credits ?? 0;
}

/** The stored unlock answered again for a retry of the same request. */
async function replayOf(
	userId: Id,
	doc: UnlockDoc
): Promise<WardrobeUnlockResult> {
	return {
		credits: await creditsOf(userId),
		itemId: doc.itemId,
		priceCents: doc.priceCents,
		replayed: true,
		unlockId: String(doc._id),
	};
}

/** An existing unlock: a replay of this request, or 409 ALREADY_OWNED. */
async function settleExisting(
	userId: Id,
	itemId: string,
	requestId: string
): Promise<WardrobeUnlockResult | null> {
	const existing = await WardrobeUnlockModel.findOne({
		itemId,
		userId,
	}).lean<UnlockDoc>();
	if (!existing) {
		return null;
	}
	if (existing.requestId && existing.requestId === requestId) {
		return replayOf(userId, existing);
	}
	throw alreadyOwned();
}

/**
 * Spend the item's price in credits and own it, in one transaction. Already
 * owned: `409 ALREADY_OWNED`, nothing spent (a retry of the same request
 * replays the unlock). Not enough credits: the wallet's `INSUFFICIENT_FUNDS`,
 * nothing written. Unlocking the pinned goal clears the goal.
 */
export async function unlockItem(
	userId: Id,
	itemId: string,
	requestId: string
): Promise<WardrobeUnlockResult> {
	const item = requireItem(itemId);
	const price = priceCents(item);
	const settled = await settleExisting(userId, item.id, requestId);
	if (settled) {
		return settled;
	}
	try {
		return await withTransaction(async (session) => {
			const owned = await WardrobeUnlockModel.exists({
				itemId: item.id,
				userId,
			}).session(session);
			if (owned) {
				throw alreadyOwned();
			}
			const unlockId = new mongoose.Types.ObjectId();
			const credits = await debit(userId, "credits", price, {
				meta: { itemId: item.id, name: item.name, requestId },
				reason: unlockReason(item.id),
				ref: { id: unlockId, type: "WardrobeUnlock" },
				session,
			});
			await WardrobeUnlockModel.create(
				[
					{
						_id: unlockId,
						itemId: item.id,
						priceCents: price,
						requestId,
						userId,
					},
				],
				{ session }
			);
			await WardrobeGoalModel.deleteOne(
				{ itemId: item.id, userId },
				{ session }
			);
			return {
				credits,
				itemId: item.id,
				priceCents: price,
				replayed: false,
				unlockId: String(unlockId),
			};
		});
	} catch (error) {
		// Lost a race: the other insert either hit the unique index or, when the
		// transaction was retried after a write conflict, was already committed
		// (ALREADY_OWNED). Either way the same request replays its unlock.
		const ownedNow =
			error instanceof WardrobeError && error.code === "ALREADY_OWNED";
		if (isDuplicateKeyError(error) || ownedNow) {
			const raced = await settleExisting(userId, item.id, requestId);
			if (raced) {
				return raced;
			}
		}
		throw error;
	}
}

/** Pin (or with null, clear) the item the player is saving for. */
export async function setGoal(
	userId: Id,
	itemId: string | null
): Promise<{ itemId: string | null }> {
	if (itemId === null) {
		await WardrobeGoalModel.deleteOne({ userId });
		return { itemId: null };
	}
	const item = requireItem(itemId);
	await WardrobeGoalModel.updateOne(
		{ userId },
		{ $set: { itemId: item.id } },
		{ upsert: true }
	);
	return { itemId: item.id };
}

// use_item.php: Shelf Expanders (once backpack expanders), refunds, the mystery bundle, gift cards,
// the Titan+ gift and EXP packs. Each handler consumes the row in the caller's
// transaction; the definition is unequipped when the last copy is used.
import type { FoundSurface } from "@hype/contracts/found";
import type { UseResult } from "@hype/contracts/inventory";
import {
	SHELF_EXPANDER_FUNCTION,
	SHELF_RULES,
	shelvesFromSlots,
} from "@hype/contracts/market-limits";
import { ProfileModel, StoreItemModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";
import { isCheatCodeFunction } from "@hype/game-contract";

import { recordXpDay } from "../core/xp-day";
import { recordXpEntry } from "../core/xp-ledger";
import { addSeasonXp } from "../progression/seasons/xp";
import { MYSTERY_BUNDLE, PLUS_GIFT_MS, REFUND_CREDITS } from "./catalog";
import { InventoryError } from "./errors";
import { type FoundRef, itemRefs, recordUnboxed } from "./found";
import type { CauseServer, ItemEnd } from "./item-history";
import {
	type ClientSession,
	consume,
	grantItems,
	type Id,
	loadOwned,
	type Owner,
	type StoreItemDoc,
} from "./items";
import { pruneLoadout } from "./loadout";

const GIFT_RE = /^Item_Gift(\d+)$/u;
const EXP_RE = /Item_EXPPack(\d+)/u;

const notUsable = () =>
	new InventoryError(400, "NOT_USABLE", "This item cannot be used.");

/**
 * Where a use happened: the game passes its server (drops feed) and the
 * surface the player watched it on (items it hands out are written seen
 * there in the found-items inbox; default the website).
 */
export interface UseOrigin {
	server?: CauseServer | null;
	surface?: FoundSurface;
}

interface UseContext {
	inventoryId: Id;
	item: StoreItemDoc;
	origin: UseOrigin;
	owner: Owner;
	session: ClientSession;
}

/** A used item ends: written to the item history by `consume`. */
const APPLIED: ItemEnd = { event: "used", via: "applied" };

/**
 * Item_BackpackExpander, the Shelf Expander: Epic +1 / Legendary +2 market
 * shelves, kept as +100 / +200 `Profile.maxSlots` (see `shelvesFromSlots`).
 * Refused, and not consumed, when it would take the stall past the cap.
 */
async function applyShelfExpander({
	inventoryId,
	item,
	owner,
	session,
}: UseContext): Promise<UseResult> {
	const add = SHELF_RULES.perExpander[item.quality ?? ""];
	if (!add) {
		throw notUsable();
	}
	const { base, cap, slotsPerShelf } = SHELF_RULES;
	// shelvesFromSlots(maxSlots) + add <= cap, as one conditional write.
	const below = (cap - base - add + 1) * slotsPerShelf;
	const profile = await ProfileModel.findOneAndUpdate(
		{
			$or: [{ maxSlots: { $lt: below } }, { maxSlots: null }],
			userId: owner.userId,
		},
		{ $inc: { maxSlots: add * slotsPerShelf } },
		{ projection: { maxSlots: 1 }, returnDocument: "after", session }
	).lean();
	if (!profile) {
		throw new InventoryError(
			400,
			"SHELF_LIMIT",
			`Your market stall cannot go past ${cap} shelves. The Shelf Expander was not used and is still in your inventory.`
		);
	}
	await consume(owner, inventoryId, session, APPLIED);
	const total = shelvesFromSlots(profile.maxSlots);
	return {
		consumed: true,
		message: `Your market stall now has ${total} shelves.`,
	};
}

/** Item_Refund: +$15.00 */
async function applyRefund({
	inventoryId,
	owner,
	session,
}: UseContext): Promise<UseResult> {
	await consume(owner, inventoryId, session, APPLIED);
	await credit(owner.userId, "credits", REFUND_CREDITS, {
		reason: "inventory.use.refund",
		ref: { id: String(inventoryId), type: "InventoryItem" },
		session,
	});
	return {
		consumed: true,
		message: "$15.00 was credited to your account balance.",
	};
}

/** Item_Mystery: 5× item 2330 + 5× item 2331. */
async function applyMysteryBundle({
	inventoryId,
	item,
	origin,
	owner,
	session,
}: UseContext): Promise<UseResult> {
	await consume(owner, inventoryId, session, APPLIED);
	const rewards = await StoreItemModel.find(
		{ legacyId: { $in: MYSTERY_BUNDLE.map(([id]) => id) } },
		{ _id: 1, legacyId: 1 },
		{ session }
	).lean();
	const refs: FoundRef[] = [];
	for (const [legacyId, qty] of MYSTERY_BUNDLE) {
		const reward = rewards.find((r) => r.legacyId === legacyId);
		if (!reward) {
			throw new InventoryError(
				400,
				"REWARD_MISSING",
				"This bundle's contents are unavailable."
			);
		}
		// biome-ignore lint/performance/noAwaitInLoops: sequential writes in one transaction session
		const ids = await grantItems(owner, reward._id, qty, session, {
			cause: {
				origin: "chest",
				ref: { id: inventoryId, type: "InventoryItem" },
				server: origin.server,
				sourceItemId: item._id,
			},
		});
		refs.push(...itemRefs(ids, reward._id));
	}
	await recordUnboxed(owner, refs, origin.surface ?? "web", session);
	return { consumed: true, message: "Merry Christmas!" };
}

/** Item_Gift…Plus: extend Titan Plus by 31 days (from now when expired). */
async function applyPlusGift({
	inventoryId,
	owner,
	session,
}: UseContext): Promise<UseResult> {
	await consume(owner, inventoryId, session, APPLIED);
	const profile = await ProfileModel.findOne(
		{ userId: owner.userId },
		{ plusUntil: 1 },
		{ session }
	).lean();
	const now = Date.now();
	const current = profile?.plusUntil?.getTime() ?? 0;
	const base = Math.max(current, now);
	await ProfileModel.updateOne(
		{ userId: owner.userId },
		{ $set: { plusUntil: new Date(base + PLUS_GIFT_MS) } },
		{ session }
	);
	return {
		consumed: true,
		message:
			current > now
				? "Your Titan+ subscription was successfully extended by 1 month."
				: "Welcome to Titan+!",
	};
}

/** Item_Gift<N>: +$N.00 wallet credit. */
async function applyGiftCard(ctx: UseContext): Promise<UseResult> {
	const dollars = Number(GIFT_RE.exec(ctx.item.function ?? "")?.[1]);
	if (!(Number.isSafeInteger(dollars) && dollars > 0)) {
		throw notUsable();
	}
	await consume(ctx.owner, ctx.inventoryId, ctx.session, APPLIED);
	await credit(ctx.owner.userId, "credits", dollars * 100, {
		reason: "inventory.use.giftcard",
		ref: { id: String(ctx.inventoryId), type: "InventoryItem" },
		session: ctx.session,
	});
	return {
		consumed: true,
		message: `You have credited $${dollars}.00 to your wallet balance.`,
	};
}

/** Item_EXPPack<N>: +N XP. */
async function applyExpPack(ctx: UseContext): Promise<UseResult> {
	const exp = Number(EXP_RE.exec(ctx.item.function ?? "")?.[1]);
	if (!(Number.isSafeInteger(exp) && exp > 0)) {
		throw notUsable();
	}
	const used = await consume(ctx.owner, ctx.inventoryId, ctx.session, APPLIED);
	const after = await ProfileModel.findOneAndUpdate(
		{ userId: ctx.owner.userId },
		{ $inc: { score: exp } },
		{ projection: { score: 1 }, returnDocument: "after", session: ctx.session }
	).lean<{ score: number }>();
	if (after) {
		await recordXpEntry(
			ctx.owner.userId,
			exp,
			after.score,
			{
				meta: { itemId: String(ctx.item._id), serial: used.serial ?? null },
				reason: "inventory.use.exppack",
				ref: { id: String(ctx.inventoryId), type: "InventoryItem" },
			},
			ctx.session
		);
	}
	await recordXpDay(ctx.owner.steamId, exp, ctx.session);
	await addSeasonXp({
		now: new Date(),
		session: ctx.session,
		steamId: ctx.owner.steamId,
		userId: ctx.owner.userId,
		xp: exp,
	});
	return {
		consumed: true,
		message: `You have applied ${exp} XP onto your account.`,
	};
}

function applyHandler(
	fn: string
): ((ctx: UseContext) => Promise<UseResult>) | null {
	if (fn === SHELF_EXPANDER_FUNCTION) {
		return applyShelfExpander;
	}
	if (fn === "Item_Refund") {
		return applyRefund;
	}
	if (fn === "Item_Mystery") {
		return applyMysteryBundle;
	}
	if (fn.includes("Item_Gift")) {
		return fn.includes("Plus") ? applyPlusGift : applyGiftCard;
	}
	if (fn.includes("Item_EXPPack")) {
		return applyExpPack;
	}
	return null;
}

/**
 * use_item.php: Shelf Expanders, refunds, mystery bundle, gift cards, Titan+ gift,
 * EXP packs. Cheat codes switch on an in-game effect, so the website refuses
 * them without consuming the unit (the game uses them through `store.use`).
 */
export function applyItem(
	owner: Owner,
	inventoryId: Id,
	origin: UseOrigin = {}
): Promise<UseResult> {
	return withTransaction(async (session) => {
		const { item } = await loadOwned(owner, inventoryId, session);
		if (isCheatCodeFunction(item.function ?? "")) {
			throw new InventoryError(
				400,
				"NOT_USABLE",
				"Use this in game from your inventory. The item was not consumed."
			);
		}
		const handler = applyHandler(item.function ?? "");
		if (!handler) {
			throw notUsable();
		}
		const result = await handler({
			inventoryId,
			item,
			origin,
			owner,
			session,
		});
		if (result.consumed) {
			await pruneLoadout(owner.userId, { itemIds: [item._id], session });
		}
		return result;
	});
}

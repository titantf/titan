// Server-side item grants of the store domain, all through the reward kernel
// (ARCHITECTURE.md §10.5): the `chest` reward kind, server-wide consumable
// grants (Stack of Chests, Basket of Eggs — legacy stackofchests.sp and
// egg/basketofeggs.sp, rows I4/I5) and supply fragment rolls (legacy
// misc/fragment/supply{drop,chest}.sp, rows 91–95).
import type { ItemSource } from "@hype/contracts/item-source";
import { GamePresenceModel, StoreItemModel } from "@hype/db";
import { pick, randomInt } from "@hype/db/lib/fair";
import {
	BASKET_OF_EGGS_IDS,
	FRAGMENT_CARD_RARITY,
	FRAGMENT_CONSUMABLE_RARITY,
	FRAGMENT_CONSUMABLE_ROLL_SPACE,
	FRAGMENT_EXCLUSIVE_RANGE,
	FRAGMENT_ROLLS,
	type FragmentFunction,
	type GrantedItem,
	ITEM_RARITY_ORDER,
	MAX_CONSUMABLE_RECIPIENTS,
	STACK_OF_CHESTS_TABLE,
} from "@hype/game-contract";

import { DROP_EXCLUDED_FUNCTION_RE } from "../../inventory/catalog";
import { poolOf } from "../../inventory/drop-pool";
import { type ClientSession, pickRandomItem } from "../../inventory/items";
import { droppableFilter } from "../../inventory/variants";
import type { MadeFrom } from "../../market/item-hold";
import { GameRejection } from "../core/errors";
import type { FoundVia } from "../core/found";
import type { EventCtx } from "../core/registry";
import { grantRewards, type RewardHandler } from "../core/rewards";
import type { ObjectId } from "../core/types";
import { itemsByLegacyId, type StoreItemDoc, toGranted } from "./items";

/** Roll a `{ min }` table (rows sorted by `min` descending). */
export function rollTable<T extends { min: number }>(
	table: readonly T[],
	roll: number
): T {
	const row = table.find((r) => roll >= r.min) ?? table.at(-1);
	if (!row) {
		throw new Error("rollTable: empty table");
	}
	return row;
}

/** Grant one unit of `item` to a user through the kernel; returns the granted row. */
async function grantOne(
	ctx: EventCtx,
	recipient: { steamId: string; userId: ObjectId },
	item: StoreItemDoc,
	reason: string,
	{
		earned,
		found,
		heldUntil,
		noResale,
		sourceItemId,
	}: MadeFrom & {
		earned?: ItemSource;
		found?: FoundVia;
		sourceItemId?: ObjectId;
	} = {}
): Promise<GrantedItem> {
	const summary = await grantRewards(
		ctx,
		recipient.userId,
		[
			{
				itemRef: String(item._id),
				kind: "item",
				qty: 1,
				...(found ? { found } : {}),
			},
		],
		{ earned, heldUntil, noResale, reason, sourceItemId }
	);
	const inventoryId = summary.items[0]?.inventoryIds[0];
	if (!inventoryId) {
		throw new Error("grantOne: kernel granted nothing");
	}
	return toGranted(item, inventoryId, recipient.steamId);
}

/* ---------------------------- chest reward kind ---------------------------- */

/** Legacy chest item per rarity (`Item_Create(…, 870 | 2515..2518, …)`). */
const CHEST_BY_TIER = new Map(
	STACK_OF_CHESTS_TABLE.map((r) => [r.quality.toLowerCase(), r.legacyId])
);

/**
 * `{ kind: "chest", tier?, found? }` for every domain (level-ups, quests,
 * contracts, rebirth): one chest item of that rarity (default Common).
 * `found` names how it reached the player (a rebirth's chests say so in the
 * new items window); left out, it is a reward. `earned` is what the player did.
 */
export const chestRewardHandler: RewardHandler = async (
	ctx,
	{ reward, steamId, userId }
) => {
	const {
		earned,
		found,
		tier = "common",
	} = reward.kind === "chest"
		? reward
		: { earned: undefined, found: undefined, tier: "" };
	return await grantChest(ctx, { steamId, userId }, tier, { earned, found });
};

/** One chest item of rarity `tier`. `how`: also what it keeps of what it is made from. */
export async function grantChest(
	ctx: EventCtx,
	recipient: { steamId: string; userId: ObjectId },
	tier: string,
	how: MadeFrom & { earned?: ItemSource; found?: FoundVia }
): Promise<GrantedItem> {
	const legacyId = CHEST_BY_TIER.get(tier.toLowerCase());
	if (legacyId === undefined) {
		throw new GameRejection("INVALID_REWARD", `Unknown chest tier ${tier}`);
	}
	const item = (await itemsByLegacyId(ctx, [legacyId])).get(legacyId);
	if (!item) {
		throw new GameRejection("REWARD_MISSING", "Chest item is not available");
	}
	return await grantOne(ctx, recipient, item, "chest", how);
}

/* ------------------------- server-wide consumables ------------------------- */

/** Players with an open session on the calling server (the actor always included). */
async function presentRecipients(
	ctx: EventCtx,
	actor: { steamId: string; userId: ObjectId }
): Promise<{ steamId: string; userId: ObjectId }[]> {
	const docs = await GamePresenceModel.find(
		{ endedAt: null, serverId: ctx.server._id, userId: { $ne: null } },
		{ steamId: 1, userId: 1 },
		{ session: ctx.session }
	)
		.sort({ startedAt: 1 })
		.limit(MAX_CONSUMABLE_RECIPIENTS * 2)
		.lean<{ steamId: string; userId: ObjectId }[]>();
	const seen = new Set<string>([actor.steamId]);
	const list = [actor];
	for (const d of docs) {
		if (!seen.has(d.steamId) && list.length < MAX_CONSUMABLE_RECIPIENTS) {
			seen.add(d.steamId);
			list.push({ steamId: d.steamId, userId: d.userId });
		}
	}
	return list;
}

/**
 * Stack of Chests / Basket of Eggs: one rolled item for every player on the
 * server. Recipients other than the actor get a `store.gift` notice.
 * `from`: the hold and shop rule of the used consumable.
 */
export async function grantToServer(
	ctx: EventCtx,
	actor: { steamId: string; userId: ObjectId },
	fn: "Item_StackOfChests" | "Item_BasketOfEggs",
	fromName: string,
	from: MadeFrom = {}
): Promise<GrantedItem[]> {
	const ids =
		fn === "Item_StackOfChests"
			? STACK_OF_CHESTS_TABLE.map((r) => r.legacyId)
			: [...BASKET_OF_EGGS_IDS];
	const items = await itemsByLegacyId(ctx, ids);
	if (items.size === 0) {
		throw new GameRejection("REWARD_MISSING", "Reward items are unavailable");
	}
	const recipients = await presentRecipients(ctx, actor);
	const grants: GrantedItem[] = [];
	for (const recipient of recipients) {
		const legacyId =
			fn === "Item_StackOfChests"
				? rollTable(STACK_OF_CHESTS_TABLE, randomInt(0, 101)).legacyId
				: pick(BASKET_OF_EGGS_IDS);
		const item = items.get(legacyId);
		if (!item) {
			continue;
		}
		// Everyone but the actor got it as a gift from the actor.
		const gift: FoundVia | undefined =
			recipient.steamId === actor.steamId
				? undefined
				: { from: { name: fromName, userId: actor.userId }, method: "gift" };
		// biome-ignore lint/performance/noAwaitInLoops: grants share the event transaction
		const granted = await grantOne(ctx, recipient, item, fn, {
			...from,
			found: gift,
		});
		grants.push(granted);
		if (recipient.steamId !== actor.steamId) {
			ctx.notice(recipient.steamId, "store.gift", {
				from: fromName,
				item: granted,
				source: fn,
			});
		}
	}
	return grants;
}

/* --------------------------------- fragments -------------------------------- */

const fragmentBase = () => ({
	function: { $not: DROP_EXCLUDED_FUNCTION_RE },
	type: { $ne: "Display" },
	...droppableFilter(),
});

/** The trading cards of `quality` a fragment can hold. Exported for tests. */
export const fragmentCardPool = (quality: string) => ({
	...droppableFilter(),
	quality,
	type: "Trading Card",
});

const rollCount = ([min, max]: readonly [number, number]) =>
	randomInt(min, max + 1);

/**
 * A random drop-pool consumable of `quality`, or of the next lower rarity that
 * has one, so a roll for a rarity whose pool is empty still drops something.
 * Null only when the pool is empty at or below `quality`.
 */
export async function pickConsumableAtOrBelow(
	quality: string,
	session?: ClientSession,
	made: MadeFrom = {}
): Promise<StoreItemDoc | null> {
	const rank = ITEM_RARITY_ORDER.indexOf(
		quality as (typeof ITEM_RARITY_ORDER)[number]
	);
	const chain = rank === -1 ? [quality] : ITEM_RARITY_ORDER.slice(0, rank + 1);
	for (const q of [...chain].reverse()) {
		// biome-ignore lint/performance/noAwaitInLoops: stops at the first rarity with items
		const item = await pickRandomItem(
			poolOf({ ...fragmentBase(), quality: q, type: "Consumable" }, made),
			session
		);
		if (item) {
			return item;
		}
	}
	return null;
}

/** Supply drop / supply chest fragment: consumables, exclusives and trading cards. */
export async function rollFragment(
	ctx: EventCtx,
	owner: { steamId: string; userId: ObjectId },
	fn: FragmentFunction,
	{ itemId, ...made }: MadeFrom & { itemId?: ObjectId } = {}
): Promise<GrantedItem[]> {
	const from = { ...made, sourceItemId: itemId };
	const rolls = FRAGMENT_ROLLS[fn];
	const granted: GrantedItem[] = [];
	for (let i = rollCount(rolls.consumables); i > 0; i -= 1) {
		const { quality } = rollTable(
			FRAGMENT_CONSUMABLE_RARITY,
			randomInt(1, FRAGMENT_CONSUMABLE_ROLL_SPACE + 1)
		);
		// biome-ignore lint/performance/noAwaitInLoops: rolls share the event transaction
		const item = await pickConsumableAtOrBelow(quality, ctx.session, made);
		if (item) {
			granted.push(await grantOne(ctx, owner, item, fn, from));
		}
	}
	const picks: Record<string, unknown>[] = [];
	for (let i = rollCount(rolls.exclusives); i > 0; i -= 1) {
		picks.push({
			...fragmentBase(),
			legacyId: {
				$gte: FRAGMENT_EXCLUSIVE_RANGE[0],
				$lte: FRAGMENT_EXCLUSIVE_RANGE[1],
			},
		});
	}
	for (let i = rollCount(rolls.cards); i > 0; i -= 1) {
		const { quality } = rollTable(FRAGMENT_CARD_RARITY, randomInt(1, 101));
		picks.push(fragmentCardPool(quality));
	}
	for (const filter of picks) {
		// biome-ignore lint/performance/noAwaitInLoops: rolls share the event transaction
		const item = (await pickRandomItem(
			poolOf(filter, made),
			ctx.session
		)) as StoreItemDoc | null;
		if (item) {
			granted.push(await grantOne(ctx, owner, item, fn, from));
		}
	}
	return granted;
}

/** Item definitions for a list of ids (the mystery bundle reveal). */
export const itemsById = async (ctx: EventCtx, ids: readonly ObjectId[]) =>
	await StoreItemModel.find({ _id: { $in: ids } }, null, {
		session: ctx.session,
	}).lean<StoreItemDoc[]>();

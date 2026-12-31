// `store.use` (legacy titan/item/type/misc.sp + misc/**, rows 75–96): use a
// miscellaneous item by inventory id. Effects compose the website services
// inside the event transaction (inventory `openChest` / `applyItem` join it
// through `withTransaction`'s ambient session), the reward kernel (EXP packs,
// fragments) and quests-law (`alterQuest`). Every consumed row goes through
// inventory `consumeAndRelease`, which also unequips the definition when the
// last copy is gone (`pruneLoadout`).
import { expPackMessage } from "@hype/contracts/exp-pack";
import type { ChestResult, ItemDef } from "@hype/contracts/inventory";
import { unusualName } from "@hype/contracts/unusual-effects";
import {
	GameEventModel,
	InventoryItemModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { getBalances } from "@hype/db/lib/wallet";
import {
	FRAGMENT_ROLLS,
	type FragmentFunction,
	type GrantedItem,
	isCheatCodeFunction,
	LIMITS,
	STORE_USE_COOLDOWN_SECONDS,
	type StoreUseKind,
	type StoreUsePayload,
	type StoreUseResult,
} from "@hype/game-contract";

import {
	applyItem,
	collectableMessage,
	consumeAndRelease,
	isCollectableTier,
	logCollectableRefused,
	MYSTERY_BUNDLE,
	openChest,
	SEASONAL_CHESTS,
} from "../../inventory";
import { rollsRarity } from "../../inventory/time-capsule";
import { copyToUse, type UsedCopy } from "../../inventory/use-order";
import {
	ITEM_WRAPPED,
	isWrapped,
	wrappedMessage,
} from "../../inventory/wrapped";
import { type MadeFrom, madeFrom } from "../../market/item-hold";
import { causeServer } from "../core/item-cause";
import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import { activateCheatCode, cheatDefOf, cheatMessage } from "./cheats";
import { itemsById, rollFragment } from "./grants";
import { ownerOf, type StoreItemDoc, toGranted, toItemRef } from "./items";
import { alterQuest } from "./quest-alter";

const EXP_PACK_RE = /^Item_EXPPack(\d{1,9})$/i;
const MILLI = 1000;

/** What `store.use` does with an item function (null = not usable here). */
export function kindOfUse(fn: string): StoreUseKind | null {
	if (rollsRarity(fn) || Object.hasOwn(SEASONAL_CHESTS, fn)) {
		return "chest";
	}
	if (Object.hasOwn(FRAGMENT_ROLLS, fn)) {
		return "fragment";
	}
	if (fn === "Item_BackpackExpander") {
		return "expander";
	}
	if (fn === "Item_Refund") {
		return "refund";
	}
	if (fn === "Item_Mystery") {
		return "mystery";
	}
	if (fn === "Item_QuestAlter") {
		return "questAlter";
	}
	if (fn.includes("Item_Gift")) {
		return fn.includes("Plus") ? "plusGift" : "giftCard";
	}
	if (EXP_PACK_RE.test(fn)) {
		return "expPack";
	}
	if (isCheatCodeFunction(fn)) {
		return "cheatCode";
	}
	return null;
}

/** 5 s between two applied `store.use` of a player (legacy chest cooldown). */
async function checkCooldown(ctx: EventCtx): Promise<void> {
	const since = new Date(
		ctx.occurredAt.getTime() - STORE_USE_COOLDOWN_SECONDS * 1000
	);
	const recent = await GameEventModel.exists({
		_id: { $ne: ctx.gameEventId },
		occurredAt: { $gt: since, $lte: ctx.occurredAt },
		// Index { steamId, receivedAt }: only the last minutes, not every event
		// the player ever sent (23,500 rows, 3 s on a busy disk, #1467). An
		// event arrives at most this long before the time it carries.
		receivedAt: {
			$gt: new Date(since.getTime() - LIMITS.maxFutureSkewSeconds * 1000),
		},
		status: "applied",
		steamId: ctx.steamId,
		type: "store.use",
	}).session(ctx.session);
	if (recent) {
		ctx.reject(
			"COOLDOWN",
			`You cannot use another item for ${STORE_USE_COOLDOWN_SECONDS} seconds.`
		);
	}
}

/**
 * Remove the used row and unequip its definition when it was the last copy
 * (ITEM_GONE for the loser of a race). Returns its hold (#483).
 */
async function consumeRow(
	ctx: EventCtx,
	item: StoreItemDoc,
	inventoryId: string
): Promise<MadeFrom> {
	const owner = ownerOf(ctx);
	// A website action stores no GameEvent: its ledger ref names the action.
	const site = ctx.origin === "site";
	const used = await consumeAndRelease(
		owner,
		inventoryId,
		item._id,
		ctx.session,
		{
			event: "used",
			ref:
				site && ctx.ledgerRef
					? ctx.ledgerRef
					: { id: ctx.gameEventId, type: "GameEvent" },
			via: site ? "opened" : "in-game",
		}
	);
	ctx.budget("itemsDestroyed", 1);
	ctx.touch(owner.steamId, "inventory", "loadout");
	return madeFrom([used]);
}

/** Open a Supply Drop / Supply Chest Fragment: use up the unit, roll its items (in game and on the website). */
export async function openFragment(
	ctx: EventCtx,
	item: StoreItemDoc,
	inventoryId: string
): Promise<GrantedItem[]> {
	const from = await consumeRow(ctx, item, inventoryId);
	return await rollFragment(
		ctx,
		ownerOf(ctx),
		item.function as FragmentFunction,
		{ ...from, itemId: item._id }
	);
}

const emptyResult = (
	item: StoreItemDoc,
	kind: StoreUseKind,
	message: string
): StoreUseResult => ({
	creditsCents: 0,
	item: toItemRef(item),
	items: [],
	kind,
	message,
	upgraded: false,
	xp: 0,
});

/** "Unusual Title: Boss (Burning Flames)" (#1449), or the plain name. */
const openedName = ({
	item,
	unusual,
}: Pick<ChestResult, "item" | "unusual">) =>
	unusual ? `${unusualName(unusual, item.name)} (${unusual.name})` : item.name;

/** The copy of the bonus Chemistry Set this opening just gave (#5277). */
async function bonusSetCopy(
	ctx: EventCtx,
	userId: ObjectId,
	item: ItemDef
): Promise<Pick<ChestResult, "inventoryId" | "item">[]> {
	const copy = await InventoryItemModel.findOne(
		{ itemId: item.itemId, userId },
		{ _id: 1 },
		{ session: ctx.session }
	)
		.sort({ _id: -1 })
		.lean();
	return copy ? [{ inventoryId: String(copy._id), item }] : [];
}

async function openChestUse(
	ctx: EventCtx,
	item: StoreItemDoc,
	inventoryId: string
): Promise<StoreUseResult> {
	const owner = ownerOf(ctx);
	const opened = await openChest(owner, inventoryId, {
		server: await causeServer(ctx),
		surface: "game",
	});
	// A Time Capsule gives two items (#935).
	const rolled = opened.bonus ? [opened, opened.bonus] : [opened];
	const set = opened.chemistrySet;
	const gave = [
		...rolled,
		...(set ? await bonusSetCopy(ctx, owner.userId, set) : []),
	];
	ctx.budget("itemsOut", gave.length);
	ctx.touch(owner.steamId, "inventory", "loadout");
	const items: GrantedItem[] = [];
	for (const { inventoryId: newId, item: won } of gave) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction runs one query at a time
		const reward = await StoreItemModel.findById(won.itemId, null, {
			session: ctx.session,
		}).lean<StoreItemDoc>();
		if (reward) {
			items.push(toGranted(reward, newId, owner.steamId));
		}
	}
	const kept = openedName(opened);
	const message = opened.goldenKey
		? `Golden Key: rolled ${kept} and ${opened.goldenKey.other.name}, kept ${kept}`
		: `You have unboxed: ${rolled.map(openedName).join(" and ")}`;
	return {
		...emptyResult(
			item,
			"chest",
			set ? `${message} and a bonus ${set.name}` : message
		),
		items,
		upgraded: opened.upgraded,
	};
}

/** Gift cards, Titan+ gift, refund, mystery bundle, Shelf Expander (inventory `applyItem`). */
async function applyInventoryUse(
	ctx: EventCtx,
	item: StoreItemDoc,
	kind: StoreUseKind,
	inventoryId: string
): Promise<StoreUseResult> {
	const owner = ownerOf(ctx);
	const before = await getBalances(owner.userId, ctx.session);
	const { message } = await applyItem(owner, inventoryId, {
		server: await causeServer(ctx),
		surface: "game",
	});
	const after = await getBalances(owner.userId, ctx.session);
	const result = emptyResult(item, kind, message);
	const credits = Math.max(0, (after?.credits ?? 0) - (before?.credits ?? 0));
	if (credits > 0) {
		ctx.budget("creditsOutCents", credits);
		ctx.hot(owner.steamId, "wallet.credits", after?.credits ?? 0);
		result.creditsCents = credits;
	}
	ctx.touch(owner.steamId, "inventory", "loadout");
	if (kind === "expander" || kind === "plusGift") {
		const profile = await ProfileModel.findOne(
			{ userId: owner.userId },
			{ maxSlots: 1, plusUntil: 1 },
			{ session: ctx.session }
		).lean<{ maxSlots?: number; plusUntil?: Date | null }>();
		if (kind === "expander") {
			result.maxSlots = profile?.maxSlots ?? 0;
		} else {
			result.plusUntil = Math.floor(
				(profile?.plusUntil?.getTime() ?? 0) / 1000
			);
			ctx.touch(owner.steamId, "profile", "plus");
		}
	}
	if (kind === "mystery") {
		const rows = await InventoryItemModel.find(
			{ userId: owner.userId },
			{ itemId: 1 },
			{ session: ctx.session }
		)
			.sort({ _id: -1 })
			.limit(MYSTERY_BUNDLE.reduce((n, [, qty]) => n + qty, 0))
			.lean<{ _id: ObjectId; itemId: ObjectId }[]>();
		const defs = new Map(
			(
				await itemsById(
					ctx,
					rows.map((r) => r.itemId)
				)
			).map((d) => [String(d._id), d])
		);
		result.items = rows.flatMap((r) => {
			const def = defs.get(String(r.itemId));
			return def ? [toGranted(def, r._id, owner.steamId)] : [];
		});
		ctx.budget("itemsOut", result.items.length);
	}
	return result;
}

export async function applyUse(
	ctx: EventCtx,
	payload: StoreUsePayload
): Promise<StoreUseResult> {
	const owner = ownerOf(ctx);
	await checkCooldown(ctx);
	const row = await InventoryItemModel.findOne(
		{ _id: payload.inventoryId, userId: owner.userId },
		{
			customName: 1,
			customText: 1,
			favourite: 1,
			itemId: 1,
			opensAt: 1,
			shiny: 1,
			strange: 1,
			unusual: 1,
			wrap: 1,
		},
		{ session: ctx.session }
	).lean<UsedCopy & { itemId: ObjectId; wrap?: unknown }>();
	if (!row) {
		ctx.reject("NOT_OWNED", "You do not own this item.");
	}
	// A wrapped present (#1351) is unwrapped first, never used or opened.
	if (isWrapped(row)) {
		ctx.reject(ITEM_WRAPPED, wrappedMessage("used"));
	}
	const item = await StoreItemModel.findById(row.itemId, null, {
		session: ctx.session,
	}).lean<StoreItemDoc>();
	if (!item) {
		ctx.reject("ITEM_NOT_FOUND", "This item no longer exists.");
	}
	// Collectable tiers are kept, never used or opened (#821).
	if (isCollectableTier(item)) {
		logCollectableRefused(item, "use");
		ctx.reject("COLLECTABLE", collectableMessage(item));
	}
	const fn = item.function ?? "";
	const kind = kindOfUse(fn);
	// The game's backpack sends the oldest of the copies that look alike.
	const inventoryId = await copyToUse(owner.userId, item, row, ctx.session);
	switch (kind) {
		case "chest":
			return await openChestUse(ctx, item, inventoryId);
		case "fragment": {
			const items = await openFragment(ctx, item, inventoryId);
			return {
				...emptyResult(item, kind, `You have opened a ${item.name}.`),
				items,
			};
		}
		case "expPack": {
			const exp = Number(EXP_PACK_RE.exec(fn)?.[1]);
			if (!(Number.isSafeInteger(exp) && exp > 0)) {
				ctx.reject("NOT_USABLE", "This item cannot be used.");
			}
			await consumeRow(ctx, item, inventoryId);
			const granted = await ctx.rewards.grant(
				owner.userId,
				[
					{
						baseMilliXp: exp * MILLI,
						// The XP on the label: no boost of any kind, rebirth included (#2050).
						exact: true,
						kind: "xp",
						ownedItem: true,
						reason: "expPack",
					},
				],
				{ reason: "store.use.expPack" }
			);
			return {
				...emptyResult(item, kind, expPackMessage(granted.xp)),
				xp: granted.xp,
			};
		}
		case "questAlter":
			await alterQuest(ctx, owner.userId);
			await consumeRow(ctx, item, inventoryId);
			return emptyResult(
				item,
				kind,
				"Your daily contract replace timer has been reset."
			);
		case "cheatCode": {
			const def = cheatDefOf(ctx, item);
			const cheat = await activateCheatCode(
				ctx,
				def,
				payload.sharedCheats !== false
			);
			await consumeRow(ctx, item, inventoryId);
			return { ...emptyResult(item, kind, cheatMessage(cheat)), cheat };
		}
		case "expander":
		case "giftCard":
		case "mystery":
		case "plusGift":
		case "refund":
			return await applyInventoryUse(ctx, item, kind, inventoryId);
		default:
			return ctx.reject(
				"NOT_USABLE",
				"This item is not meant to be used here. The item was not consumed."
			);
	}
}

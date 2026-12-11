// `store.use` (legacy titan/item/type/misc.sp + misc/**, rows 75–96): use a
// miscellaneous item by inventory id. Effects compose the website services
// inside the event transaction (inventory `openChest` / `applyItem` join it
// through `withTransaction`'s ambient session), the reward kernel (EXP packs,
// fragments) and quests-law (`alterQuest`). Every consumed row goes through
// inventory `consumeAndRelease`, which also unequips the definition when the
// last copy is gone (`pruneLoadout`).
import {
	GameEventModel,
	InventoryItemModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { getBalances } from "@hype/db/lib/wallet";
import type {
	FragmentFunction,
	GrantedItem,
	StoreUseKind,
	StoreUsePayload,
	StoreUseResult,
} from "@hype/game-contract";
import {
	FRAGMENT_ROLLS,
	isCheatCodeFunction,
	STORE_USE_COOLDOWN_SECONDS,
} from "@hype/game-contract";

import {
	applyItem,
	consumeAndRelease,
	MYSTERY_BUNDLE,
	openChest,
	SEASONAL_CHESTS,
} from "../../inventory";
import { causeServer } from "../core/item-cause";
import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import { activateCheatCode, cheatDefOf, cheatMessage } from "./cheats";
import { itemsById, rollFragment } from "./grants";
import type { StoreItemDoc } from "./items";
import { ownerOf, toGranted, toItemRef } from "./items";
import { alterQuest } from "./quest-alter";

const EXP_PACK_RE =
	/^[Ii][Tt][Ee][Mm]_[Ee][Xx][Pp][Pp][Aa][Cc][Kk](?<amount>\d{1,9})$/u;
const MILLI = 1000;

/** What `store.use` does with an item function (null = not usable here). */
export function kindOfUse(fn: string): StoreUseKind | null {
	if (fn === "Chest" || Object.hasOwn(SEASONAL_CHESTS, fn)) {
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

/** Remove the used row and unequip its definition when it was the last copy (ITEM_GONE for the loser of a race). */
async function consumeRow(
	ctx: EventCtx,
	item: StoreItemDoc,
	inventoryId: string
): Promise<void> {
	const owner = ownerOf(ctx);
	await consumeAndRelease(owner, inventoryId, item._id, ctx.session, {
		event: "used",
		ref: { id: ctx.gameEventId, type: "GameEvent" },
		via: "in-game",
	});
	ctx.budget("itemsDestroyed", 1);
	ctx.touch(owner.steamId, "inventory", "loadout");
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
	ctx.budget("itemsOut", 1);
	ctx.touch(owner.steamId, "inventory", "loadout");
	const reward = await StoreItemModel.findById(opened.item.itemId, null, {
		session: ctx.session,
	}).lean<StoreItemDoc>();
	const items: GrantedItem[] = reward
		? [toGranted(reward, opened.inventoryId, owner.steamId)]
		: [];
	return {
		...emptyResult(item, "chest", `You have unboxed: ${opened.item.name}`),
		items,
		upgraded: opened.upgraded,
	};
}

/** Gift cards, Titan+ gift, refund, mystery bundle, backpack expander (inventory `applyItem`). */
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
		{ itemId: 1 },
		{ session: ctx.session }
	).lean<{ itemId: ObjectId }>();
	if (!row) {
		ctx.reject("NOT_OWNED", "You do not own this item.");
	}
	const item = await StoreItemModel.findById(row.itemId, null, {
		session: ctx.session,
	}).lean<StoreItemDoc>();
	if (!item) {
		ctx.reject("ITEM_NOT_FOUND", "This item no longer exists.");
	}
	const fn = item.function ?? "";
	const kind = kindOfUse(fn);
	switch (kind) {
		case "chest":
			return await openChestUse(ctx, item, payload.inventoryId);
		case "fragment": {
			await consumeRow(ctx, item, payload.inventoryId);
			const items = await rollFragment(
				ctx,
				owner,
				fn as FragmentFunction,
				item._id
			);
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
			await consumeRow(ctx, item, payload.inventoryId);
			const granted = await ctx.rewards.grant(
				owner.userId,
				[{ baseMilliXp: exp * MILLI, kind: "xp", reason: "expPack" }],
				{ reason: "store.use.expPack" }
			);
			return {
				...emptyResult(
					item,
					kind,
					`You have applied ${granted.xp} XP onto your account.`
				),
				xp: granted.xp,
			};
		}
		case "questAlter":
			await alterQuest(ctx, owner.userId);
			await consumeRow(ctx, item, payload.inventoryId);
			return emptyResult(
				item,
				kind,
				"Your quest replace timer has been reset."
			);
		case "cheatCode": {
			const def = cheatDefOf(ctx, item);
			const cheat = await activateCheatCode(
				ctx,
				def,
				payload.sharedCheats !== false
			);
			await consumeRow(ctx, item, payload.inventoryId);
			return { ...emptyResult(item, kind, cheatMessage(cheat)), cheat };
		}
		case "expander":
		case "giftCard":
		case "mystery":
		case "plusGift":
		case "refund":
			return await applyInventoryUse(ctx, item, kind, payload.inventoryId);
		default:
			return ctx.reject(
				"NOT_USABLE",
				"This item is not meant to be used here. The item was not consumed."
			);
	}
}

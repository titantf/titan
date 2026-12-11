// `store.consume` and `store.consume.undelivered` (legacy
// titan/item/type/consumable.sp + consumable/**, rows 72–74, I4, I5).
//
// The server removes one owned unit atomically, auto-unequips the slot (legacy
// `Consumables_Unequip`: when it was the last unit, or always when the player
// has `reloadConsumable` off; the last unit is also unequipped from every
// other preset by inventory `pruneLoadout`) and applies the server-side part of the effect:
// grants through the reward kernel (Stack of Chests, Basket of Eggs) and the
// quest replace reset (Quest Alter). Every in-game effect is applied by
// titan-consumables from the `applied` result; when it cannot be delivered the
// plugin emits `store.consume.undelivered` and the unit is refunded once.
import {
	GameEventModel,
	GameStoreRefundModel,
	LoadoutSlotModel,
	ProfileModel,
} from "@hype/db";
import type {
	GrantedItem,
	StoreConsumePayload,
	StoreConsumeResult,
	StoreConsumeUndeliveredPayload,
	StoreItemRef,
} from "@hype/game-contract";
import {
	CONSUMABLE_FUNCTIONS,
	CONSUMABLE_SLOT_IDS,
	parseEventId,
	SERVER_SIDE_CONSUMABLES,
	UNDELIVERED_WINDOW_SECONDS,
} from "@hype/game-contract";

import { endCopy, grantItems, pruneLoadout, sortSpec } from "../../inventory";
import { GameRejection } from "../core/errors";
import type { EventCtx, PlausibilityCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import { grantToServer } from "./grants";
import { countOwned, loadItem, ownerOf, toItemRef } from "./items";
import { alterQuest } from "./quest-alter";

const CONSUMABLES = new Set<string>(CONSUMABLE_FUNCTIONS);
const SERVER_SIDE = new Set<string>(SERVER_SIDE_CONSUMABLES);

export async function applyConsume(
	ctx: EventCtx,
	payload: StoreConsumePayload
): Promise<StoreConsumeResult> {
	const owner = ownerOf(ctx);
	const item = await loadItem(ctx, payload.itemRef);
	const fn = item.function ?? "";
	if (!((item.type ?? "").includes("Consumable") && CONSUMABLES.has(fn))) {
		ctx.reject(
			"NOT_CONSUMABLE",
			"This item is not meant to be used here. The item was not consumed."
		);
	}
	// Quest Alter needs quests-law: check before anything is removed.
	if (fn === "Item_QuestAlter") {
		await alterQuest(ctx, owner.userId);
	}
	// Through the item gateway: the used unit gets its history entry.
	const removed = await endCopy(
		{ itemId: item._id, userId: owner.userId },
		{
			event: "used",
			ref: { id: ctx.gameEventId, type: "GameEvent" },
			via: "in-game",
		},
		ctx.session,
		sortSpec(["favourite", 1], ["_id", 1])
	);
	if (!removed) {
		ctx.reject("NOT_OWNED", `You do not have any ${item.name}s.`);
	}
	ctx.budget("itemsDestroyed", 1);
	const remaining = await countOwned(ctx, owner.userId, item._id);

	const profile = await ProfileModel.findOne(
		{ userId: owner.userId },
		{
			"gameSettings.loadoutPreset": 1,
			"gameSettings.reloadConsumable": 1,
			name: 1,
		},
		{ session: ctx.session }
	).lean<{
		gameSettings?: { loadoutPreset?: number; reloadConsumable?: boolean };
		name?: string;
	}>();
	let unequipped = false;
	if (!profile?.gameSettings?.reloadConsumable || remaining <= 0) {
		const res = await LoadoutSlotModel.deleteOne(
			{
				itemId: item._id,
				preset: profile?.gameSettings?.loadoutPreset ?? 0,
				slot: CONSUMABLE_SLOT_IDS[payload.slot - 1],
				userId: owner.userId,
			},
			{ session: ctx.session }
		);
		unequipped = res.deletedCount > 0;
	}
	// Last copy gone: unequip it from every preset (website rule, `pruneLoadout`).
	if (remaining <= 0) {
		const pruned = await pruneLoadout(owner.userId, {
			itemIds: [item._id],
			session: ctx.session,
		});
		unequipped ||= pruned > 0;
	}
	if (unequipped) {
		ctx.touch(owner.steamId, "loadout");
	}
	ctx.touch(owner.steamId, "inventory");

	let grants: GrantedItem[] = [];
	if (fn === "Item_StackOfChests" || fn === "Item_BasketOfEggs") {
		grants = await grantToServer(ctx, owner, fn, profile?.name ?? "");
	}
	return {
		grants,
		item: toItemRef(item),
		questAltered: fn === "Item_QuestAlter",
		remaining,
		serverSide: SERVER_SIDE.has(fn),
		slot: payload.slot,
		unequipped,
	};
}

/* ------------------------------- undelivered ------------------------------- */

/** Pre-transaction check: the consume must come from the same install. */
export function undeliveredPlausibility(
	ctx: PlausibilityCtx,
	payload: unknown
): void {
	const id = (payload as { consumeEventId?: string }).consumeEventId ?? "";
	const parsed = parseEventId(id);
	if (!parsed || parsed.installId !== ctx.install.installId) {
		throw new GameRejection("CONSUME_NOT_FOUND", "Unknown consume event");
	}
}

export async function applyUndelivered(
	ctx: EventCtx,
	payload: StoreConsumeUndeliveredPayload
): Promise<{ inventoryId: string; item: StoreItemRef }> {
	const owner = ownerOf(ctx);
	const parsed = parseEventId(payload.consumeEventId);
	if (!parsed || parsed.installId !== ctx.install.installId) {
		ctx.reject("CONSUME_NOT_FOUND", "Unknown consume event");
	}
	const consume = await GameEventModel.findOne(
		{ installId: parsed.installId, seq: parsed.seq },
		{ appliedAt: 1, result: 1, status: 1, steamId: 1, type: 1 },
		{ session: ctx.session }
	).lean<{
		appliedAt?: Date;
		result?: StoreConsumeResult;
		status: string;
		steamId: string | null;
		type: string;
	}>();
	if (
		consume?.type !== "store.consume" ||
		consume.status !== "applied" ||
		consume.steamId !== owner.steamId ||
		!consume.result
	) {
		ctx.reject("CONSUME_NOT_FOUND", "Unknown consume event");
	}
	if (consume.result.serverSide) {
		ctx.reject("NOT_REFUNDABLE", "This consumable cannot be refunded");
	}
	const appliedAt = consume.appliedAt?.getTime() ?? 0;
	if (
		ctx.occurredAt.getTime() - appliedAt >
		UNDELIVERED_WINDOW_SECONDS * 1000
	) {
		ctx.reject("REFUND_WINDOW_EXPIRED", "Too late to refund this consumable");
	}
	const already = await GameStoreRefundModel.exists({
		consumeEventId: payload.consumeEventId,
	}).session(ctx.session);
	if (already) {
		ctx.reject("ALREADY_REFUNDED", "This consumable was already refunded");
	}
	const { itemId } = consume.result.item;
	const [inventoryId] = await grantItems(owner, itemId, 1, ctx.session, {
		cause: {
			origin: "refund",
			ref: { id: ctx.gameEventId, type: "GameEvent" },
		},
	});
	if (!inventoryId) {
		throw new Error("refund: nothing granted");
	}
	await GameStoreRefundModel.create(
		[
			{
				consumeEventId: payload.consumeEventId,
				inventoryId,
				itemId,
				reason: payload.reason,
				refundEventId: ctx.eventId,
				serverId: ctx.server._id,
				steamId: owner.steamId,
				userId: owner.userId as ObjectId,
			},
		],
		{ session: ctx.session }
	);
	ctx.touch(owner.steamId, "inventory");
	return { inventoryId: String(inventoryId), item: consume.result.item };
}

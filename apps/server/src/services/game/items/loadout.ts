// Loadout events of the items domain (legacy titan/item/inventory/{equip,unequip}.sp,
// titan/item/loadout/function.sp): equip, unequip, unequip all, preset switch and
// re-roll of the random-from-favourites slots.
//
// Slot writes go through the inventory package's loadout services
// (`equipItem`, `randomizeSlot`, `unequipSlot`, `clearPreset`,
// `setActivePreset`); they join the event transaction through the ambient
// session. Only the roll bookkeeping is game-specific (./rolls).
import {
	GameLoadoutRollModel,
	InventoryItemModel,
	LoadoutSlotModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import {
	itemsEquip,
	itemsLoadoutReroll,
	itemsPresetSet,
	itemsUnequip,
	itemsUnequipAll,
} from "@hype/game-contract";

import {
	clearPreset,
	equipItem,
	randomizeSlot,
	setActivePreset,
	slotsForType,
	unequipSlot,
	withEffectFunctions,
} from "../../inventory";
import type { EventCtx } from "../core/registry";
import { registerEvent } from "../core/registry";
import type { ClientSession, ObjectId } from "../core/types";
import {
	activePreset,
	EMPTY_ITEM_FIELDS,
	itemFields,
	ownerOf,
	rollSlotId,
	slotKeyOfId,
	slotSpec,
} from "./common";
import { dropRoll, rerollPartnerOnClash, rollRandomSlots } from "./rolls";

/* --------------------------------- equip ----------------------------------- */

/**
 * Default slot of an item: its own `loadoutSlot` when that fits, else the
 * first empty fitting slot of the preset, else the first fitting slot.
 */
async function defaultSlotKey(
	userId: ObjectId,
	preset: number,
	item: { loadoutSlot?: number | null; type?: string | null },
	session: ClientSession
): Promise<string | null> {
	const fitting = slotsForType(item.type ?? "")
		.map((s) => slotKeyOfId(s.slot))
		.filter((k): k is string => k !== null);
	if (fitting.length === 0) {
		return null;
	}
	const own = item.loadoutSlot ? slotKeyOfId(item.loadoutSlot) : null;
	if (own && fitting.includes(own)) {
		return own;
	}
	const used = new Set(
		(
			await LoadoutSlotModel.find({ preset, userId }, { slot: 1 }, { session })
				.lean()
				.then((rows) => rows.map((r) => slotKeyOfId(r.slot)))
		).filter(Boolean)
	);
	return fitting.find((k) => !used.has(k)) ?? fitting[0] ?? null;
}

async function rolledFields(
	ctx: EventCtx,
	userId: ObjectId,
	preset: number,
	key: string
) {
	const roll = await GameLoadoutRollModel.findOne(
		{ slot: rollSlotId(preset, key), userId },
		{ inventoryId: 1 },
		{ session: ctx.session }
	).lean();
	if (!roll?.inventoryId) {
		return EMPTY_ITEM_FIELDS;
	}
	const row = await InventoryItemModel.findById(roll.inventoryId, null, {
		session: ctx.session,
	}).lean();
	const item = row
		? await StoreItemModel.findById(row.itemId, null, {
				session: ctx.session,
			}).lean()
		: null;
	if (!item) {
		return EMPTY_ITEM_FIELDS;
	}
	const [shown] = await withEffectFunctions(userId, [item], ctx.session);
	return itemFields(shown ?? item);
}

function presetOf(ctx: EventCtx, preset: number | undefined): number {
	return preset ?? activePreset(ctx.profile);
}

/* -------------------------------- handlers --------------------------------- */

export function registerLoadoutEvents(): void {
	registerEvent(itemsEquip, async (ctx, p, session) => {
		const owner = ownerOf(ctx);
		const preset = presetOf(ctx, p.preset);
		if (p.random) {
			const key = p.slot as string;
			const spec = slotSpec(key);
			if (!spec) {
				return ctx.reject("INVALID_SLOT");
			}
			await randomizeSlot(owner, preset, spec.id, session);
			await rollRandomSlots(ctx, owner, preset, { only: [key] });
			ctx.touch(owner.steamId, "loadout");
			return {
				preset,
				random: true,
				slot: key,
				...(await rolledFields(ctx, owner.userId, preset, key)),
			};
		}
		const row = await InventoryItemModel.findOne(
			{ _id: p.inventoryId, userId: owner.userId },
			{ itemId: 1 },
			{ session }
		).lean();
		const item = row
			? await StoreItemModel.findById(row.itemId, null, { session }).lean()
			: null;
		if (!item) {
			return ctx.reject("ITEM_NOT_FOUND");
		}
		const key =
			p.slot ?? (await defaultSlotKey(owner.userId, preset, item, session));
		const spec = key ? slotSpec(key) : null;
		if (!(key && spec)) {
			return ctx.reject("NOT_EQUIPPABLE", "This item cannot be equipped.");
		}
		await equipItem(owner, p.inventoryId as string, preset, spec.id);
		await dropRoll(owner.userId, preset, key, session);
		await rerollPartnerOnClash(ctx, owner, preset, key, String(item._id));
		ctx.touch(owner.steamId, "loadout");
		const [shown] = await withEffectFunctions(owner.userId, [item], session);
		return { preset, random: false, slot: key, ...itemFields(shown ?? item) };
	});

	registerEvent(itemsUnequip, async (ctx, p, session) => {
		const owner = ownerOf(ctx);
		const preset = presetOf(ctx, p.preset);
		const spec = slotSpec(p.slot);
		if (!spec) {
			return ctx.reject("INVALID_SLOT");
		}
		await unequipSlot(owner, preset, spec.id);
		await dropRoll(owner.userId, preset, p.slot, session);
		ctx.touch(owner.steamId, "loadout");
		return { preset, slot: p.slot };
	});

	registerEvent(itemsUnequipAll, async (ctx, p, session) => {
		const owner = ownerOf(ctx);
		const preset = presetOf(ctx, p.preset);
		const { cleared } = await clearPreset(owner, preset);
		await GameLoadoutRollModel.deleteMany(
			{ slot: { $regex: `^${preset}:` }, userId: owner.userId },
			{ session }
		);
		ctx.touch(owner.steamId, "loadout");
		return { cleared, preset };
	});

	registerEvent(itemsPresetSet, async (ctx, p, session) => {
		const owner = ownerOf(ctx);
		const profile = await ProfileModel.findOne(
			{ userId: owner.userId },
			{ gameSettingsUpdatedAt: 1 },
			{ session }
		).lean();
		const stamps = profile?.gameSettingsUpdatedAt as
			| Map<string, Date>
			| Record<string, Date>
			| undefined;
		const stamp =
			stamps instanceof Map
				? stamps.get("loadoutPreset")
				: stamps?.loadoutPreset;
		// Last write wins: a replayed older switch never overrides a newer one.
		if (stamp instanceof Date && stamp.getTime() > ctx.occurredAt.getTime()) {
			return { applied: false, preset: p.preset };
		}
		await setActivePreset(owner, p.preset);
		await ProfileModel.updateOne(
			{ userId: owner.userId },
			{ $set: { "gameSettingsUpdatedAt.loadoutPreset": ctx.occurredAt } },
			{ session }
		);
		await rollRandomSlots(ctx, owner, p.preset, { missingOnly: true });
		ctx.touch(owner.steamId, "loadout", "settings");
		return { applied: true, preset: p.preset };
	});

	registerEvent(itemsLoadoutReroll, async (ctx, p) => {
		const owner = ownerOf(ctx);
		const preset = presetOf(ctx, p.preset);
		const rolled = await rollRandomSlots(ctx, owner, preset);
		ctx.touch(owner.steamId, "loadout");
		return { preset, rolled };
	});
}

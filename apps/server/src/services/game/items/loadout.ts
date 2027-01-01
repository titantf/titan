// Loadout events of the items domain (legacy titan/item/inventory/{equip,unequip}.sp,
// titan/item/loadout/function.sp): equip, unequip, unequip all, preset switch and
// re-roll of the random-from-favourites slots.
//
// Slot writes go through the inventory package's loadout services
// (`equipItem`, `randomizeSlot`, `unequipSlot`, `clearPreset`,
// `setActivePreset`); they join the event transaction through the ambient
// session. Only the roll bookkeeping is game-specific (./rolls).
import {
	findPreset,
	layersOf,
	loadoutLayer,
	presetNameOf,
} from "@hype/contracts/loadout-presets";
import { PET_SLOT_KEY } from "@hype/contracts/pets";
import { TITLE_SLOT_KEY } from "@hype/contracts/player-titles";
import { WORN_MEDAL_SLOT_KEY } from "@hype/contracts/worn-medals";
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
	slotsForItem,
	unequipSlot,
	withEffectFunctions,
} from "../../inventory";
import { saveServerPreset, serverLink } from "../../inventory/loadout-servers";
import { readPresets } from "../../inventory/presets/list";
import { rollsOf } from "../../inventory/presets/undo";
import { isChosenAfter } from "../../inventory/slot-choice";
import { forgetEquippedTitle } from "../../titles/equipped";
import { type EventCtx, registerEvent } from "../core/registry";
import type { ClientSession, ObjectId } from "../core/types";
import { entryOf } from "./auto-shuffle";
import {
	activePreset,
	EMPTY_ITEM_FIELDS,
	itemFields,
	ownerOf,
	rollSlotId,
	slotKeyOfId,
	slotSpec,
} from "./common";
import {
	dropRoll,
	dropShuffled,
	rerollPartnerOnClash,
	rollPreset,
	rollRandomSlots,
} from "./rolls";

/* --------------------------------- equip ----------------------------------- */

/**
 * Default slot of an item: its own `loadoutSlot` when that fits, else the
 * first empty fitting slot of the preset, else the first fitting slot. A level
 * medal goes into the Medal slot, also when another one is worn there: the
 * Badge slot (#769) is for the medal the player puts in it.
 */
async function defaultSlotKey(
	userId: ObjectId,
	preset: number,
	item: {
		function?: string | null;
		loadoutSlot?: number | null;
		type?: string | null;
	},
	session: ClientSession
): Promise<string | null> {
	const fitting = slotsForItem(item)
		.map((s) => slotKeyOfId(s.slot))
		.filter((k): k is string => k !== null);
	if (fitting.length === 0) {
		return null;
	}
	const own = item.loadoutSlot ? slotKeyOfId(item.loadoutSlot) : null;
	if (own && fitting.includes(own)) {
		return own;
	}
	if (fitting.includes(WORN_MEDAL_SLOT_KEY)) {
		return WORN_MEDAL_SLOT_KEY;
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
	return preset ?? activePreset(ctx.profile, ctx.server);
}

/**
 * The layer a change in game is saved in (#2024): that of the class the player
 * is, when it has a pick of its own in this slot, else the one for everyone. So
 * what they put on is what they see.
 */
async function layerFor(
	userId: ObjectId,
	preset: number,
	key: string,
	classType: number | undefined,
	session: ClientSession
): Promise<number> {
	const spec = slotSpec(key);
	if (!(classType && spec)) {
		return preset;
	}
	const layer = loadoutLayer(preset, classType);
	const own = await LoadoutSlotModel.exists({
		preset: layer,
		slot: spec.id,
		userId,
	}).session(session);
	return own && entryOf(await readPresets(userId, session), preset)?.perClass
		? layer
		: preset;
}

/**
 * When the player last chose a preset, for "last write wins". In whole seconds,
 * as the game stamps its events: a choice on the website is not newer than a
 * switch in game within the same second (#1166).
 */
export function presetStamp(
	profile: { gameSettingsUpdatedAt?: unknown } | null | undefined
): Date | null {
	const stamps = profile?.gameSettingsUpdatedAt as
		| Map<string, Date>
		| Record<string, Date>
		| undefined;
	const at =
		stamps instanceof Map ? stamps.get("loadoutPreset") : stamps?.loadoutPreset;
	return at instanceof Date
		? new Date(Math.floor(at.getTime() / 1000) * 1000)
		: null;
}

/**
 * The worn title may have changed (#945): the game tag and the site chip read
 * it, so the profile section is re-sent and the site's memory dropped once
 * the write is in.
 */
export function titleChanged(
	ctx: EventCtx,
	owner: { steamId: string; userId: ObjectId }
): void {
	ctx.touch(owner.steamId, "profile");
	ctx.afterCommit(() => forgetEquippedTitle(owner.userId));
}

/** Refuses a change that arrives late, after a newer one of the same slot. */
async function refuseOlder(
	ctx: EventCtx,
	userId: ObjectId,
	where: Parameters<typeof isChosenAfter>[1]
): Promise<void> {
	if (await isChosenAfter(userId, where, ctx.occurredAt, ctx.session)) {
		ctx.reject("NEWER_CHOICE", "A newer choice is in this slot.");
	}
}

/** The rolls of the slots that a late "Unequip All" leaves as they are. */
async function rollsLeft(
	userId: ObjectId,
	layers: readonly number[],
	session: ClientSession
): Promise<string[]> {
	const rows = await LoadoutSlotModel.find(
		{ preset: { $in: layers }, userId },
		{ preset: 1, slot: 1 },
		{ session }
	).lean();
	return rows.flatMap(({ preset, slot }) => {
		const key = slotKeyOfId(slot);
		return key ? [rollSlotId(preset, key)] : [];
	});
}

/** "Random Item" in a slot, rolled at once. Never the title (#945). */
async function equipRandom(
	ctx: EventCtx,
	owner: { steamId: string; userId: ObjectId },
	preset: number,
	key: string,
	classType: number | undefined
) {
	const spec = slotSpec(key);
	if (!spec) {
		return ctx.reject("INVALID_SLOT");
	}
	if (key === TITLE_SLOT_KEY) {
		return ctx.reject("INVALID_SLOT", "A title is never random.");
	}
	if (key === PET_SLOT_KEY) {
		return ctx.reject("INVALID_SLOT", "A pet is never random.");
	}
	if (key === WORN_MEDAL_SLOT_KEY) {
		return ctx.reject("INVALID_SLOT", "A medal is never random.");
	}
	const layer = await layerFor(
		owner.userId,
		preset,
		key,
		classType,
		ctx.session
	);
	await refuseOlder(ctx, owner.userId, { layer, slot: spec.id });
	await randomizeSlot(owner, layer, spec.id, ctx.session, ctx.occurredAt);
	await rollRandomSlots(ctx, owner, layer, { only: [key] });
	await dropShuffled(owner.userId, preset, layer, key, ctx.session);
	ctx.touch(owner.steamId, "loadout");
	return {
		preset,
		random: true as const,
		slot: key,
		...(await rolledFields(ctx, owner.userId, layer, key)),
	};
}

/* -------------------------------- handlers --------------------------------- */

export function registerLoadoutEvents(): void {
	registerEvent(itemsEquip, async (ctx, p, session) => {
		const owner = ownerOf(ctx);
		const preset = presetOf(ctx, p.preset);
		if (p.random) {
			return await equipRandom(ctx, owner, preset, p.slot as string, p.class);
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
		const layer = await layerFor(owner.userId, preset, key, p.class, session);
		const where = { copy: row ?? undefined, layer, slot: spec.id };
		await refuseOlder(ctx, owner.userId, where);
		await equipItem(owner, p.inventoryId as string, layer, spec.id, {
			chosenAt: ctx.occurredAt,
		});
		await dropRoll(owner.userId, layer, key, session);
		await dropShuffled(owner.userId, preset, layer, key, session);
		await rerollPartnerOnClash(ctx, owner, layer, key, String(item._id));
		ctx.touch(owner.steamId, "loadout");
		if (key === TITLE_SLOT_KEY) {
			titleChanged(ctx, owner);
		}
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
		const layer = await layerFor(
			owner.userId,
			preset,
			p.slot,
			p.class,
			session
		);
		await refuseOlder(ctx, owner.userId, { layer, slot: spec.id });
		await unequipSlot(owner, layer, spec.id);
		await dropRoll(owner.userId, layer, p.slot, session);
		await dropShuffled(owner.userId, preset, layer, p.slot, session);
		ctx.touch(owner.steamId, "loadout");
		if (p.slot === TITLE_SLOT_KEY) {
			titleChanged(ctx, owner);
		}
		return { preset, slot: p.slot };
	});

	registerEvent(itemsUnequipAll, async (ctx, p, session) => {
		const owner = ownerOf(ctx);
		const preset = presetOf(ctx, p.preset);
		const { cleared } = await clearPreset(owner, preset, ctx.occurredAt);
		const layers = layersOf(preset);
		const left = await rollsLeft(owner.userId, layers, session);
		await GameLoadoutRollModel.deleteMany(
			{
				slot: { ...rollsOf(layers).slot, $nin: left },
				userId: owner.userId,
			},
			{ session }
		);
		ctx.touch(owner.steamId, "loadout");
		titleChanged(ctx, owner);
		return { cleared, preset };
	});

	registerEvent(itemsPresetSet, async (ctx, p, session) => {
		const owner = ownerOf(ctx);
		const { presets } = await readPresets(owner.userId, session);
		const entry =
			p.name === undefined
				? presets.find(({ id }) => id === p.preset)
				: findPreset(presets, p.name);
		if (!entry) {
			return ctx.reject("PRESET_NOT_FOUND", "You have no such preset.");
		}
		const { id: preset } = entry;
		const name = presetNameOf(entry);
		const profile = await ProfileModel.findOne(
			{ userId: owner.userId },
			{ gameSettingsUpdatedAt: 1, serverPresets: 1 },
			{ session }
		).lean();
		// On a server the player tied to a preset (#169) they switch that one only.
		const link = serverLink(profile, ctx.server);
		const stamp = link ? link.at : presetStamp(profile);
		// Last write wins: a replayed older switch never overrides a newer one.
		if (stamp && stamp > ctx.occurredAt) {
			return { applied: false, name, preset };
		}
		if (link) {
			await saveServerPreset(owner, String(ctx.server._id), {
				at: ctx.occurredAt,
				preset,
			});
		} else {
			await setActivePreset(owner, preset);
			await ProfileModel.updateOne(
				{ userId: owner.userId },
				{ $set: { "gameSettingsUpdatedAt.loadoutPreset": ctx.occurredAt } },
				{ session }
			);
		}
		await rollPreset(ctx, owner, preset, { missingOnly: true });
		ctx.touch(owner.steamId, "loadout", "settings");
		titleChanged(ctx, owner);
		return { applied: true, name, preset };
	});

	registerEvent(itemsLoadoutReroll, async (ctx, p) => {
		const owner = ownerOf(ctx);
		const preset = presetOf(ctx, p.preset);
		const rolled = await rollPreset(ctx, owner, preset);
		ctx.touch(owner.steamId, "loadout");
		return { preset, rolled };
	});
}

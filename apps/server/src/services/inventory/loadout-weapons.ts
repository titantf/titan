// Weapons in the titan loadout (#1349), Renown-style: per preset, each class's
// primary, secondary and melee is the player's own TF2 weapon (no row) or one
// custom weapon copy they own (@hype/contracts/weapon-loadout). A pick is a
// store_loadout row of the class slot's weapon slot id (100-126) with the
// item definition (`itemId`, so pruneLoadout drops it once no copy is left)
// and the exact copy (`inventoryId`). A pick stands for that copy only: once
// it is gone (worn out #1599, deleted, wrapped) the class slot has the TF2
// weapon again, never another copy of the same name, so a player's second one
// is not worn down without them asking for it.
// The game server reads the active preset's weapons (routes/game/domains/
// items.ts) and is told to read again by the store_loadout and
// store_inventory watches (services/game/items/index.ts, `loadout` section).
import type { TfClass } from "@hype/contracts/tf2-creations/common";
import {
	type GameWeapon,
	WEAPON_SLOT_BASE,
	WEAPON_SLOT_ID_MAX,
	type WeaponCopy,
	type WeaponLoadout,
	type WeaponPick,
	weaponClassOf,
	weaponOfSlotId,
	weaponSlotId,
	weaponSlotLabel,
} from "@hype/contracts/weapon-loadout";
import { type WeaponWear, weaponWear } from "@hype/contracts/weapon-wear";
import {
	InventoryItemModel,
	LoadoutSlotModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";

import { type ClassItems, createClassItems } from "../tf2/catalog/class-items";
import { tf2JsonSource } from "../tf2/catalog/source";
import { LOADOUT_PRESETS } from "./catalog";
import { InventoryError, itemNotFound } from "./errors";
import type { Owner } from "./items";
import { RARITY_HIGH_FIRST } from "./queries";
import { assertNotWrapped, NOT_WRAPPED } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;
type Id = string | ObjectId;

/** A custom weapon copy as stored, with its definition's rarity. */
interface OwnedWeapon {
	attrs: { id: number; value: number }[];
	classType: number;
	defindex: number;
	entityClass: string;
	inventoryId: string;
	itemId: string;
	quality: string;
	scale: number;
	slot: number;
	source: string;
	title: string;
	wear: WeaponWear | null;
}

const WEAPON_ROWS = { $gte: WEAPON_SLOT_BASE, $lte: WEAPON_SLOT_ID_MAX };

/** Every custom weapon copy the user owns (presents still wrapped left out), rarest first. */
async function ownedWeapons(userId: Id): Promise<OwnedWeapon[]> {
	const rows = await InventoryItemModel.find(
		{ userId, "weapon.classType": { $exists: true }, ...NOT_WRAPPED },
		{ itemId: 1, weapon: 1 }
	)
		.sort({ _id: -1 })
		.lean();
	const defs = await StoreItemModel.find(
		{ _id: { $in: [...new Set(rows.map((r) => String(r.itemId)))] } },
		{ quality: 1 }
	).lean();
	const quality = new Map(defs.map((d) => [String(d._id), d.quality ?? ""]));
	const rank = (q: string) => {
		const i = RARITY_HIGH_FIRST.indexOf(q as never);
		return i === -1 ? 99 : i;
	};
	const owned: OwnedWeapon[] = [];
	for (const row of rows) {
		const w = row.weapon;
		if (!w) {
			continue;
		}
		owned.push({
			attrs: (w.attrs ?? []).map((a) => ({
				id: Number(a.id),
				value: Number(a.value),
			})),
			classType: w.classType,
			defindex: w.defindex,
			entityClass: w.entityClass,
			inventoryId: String(row._id),
			itemId: String(row.itemId),
			quality: quality.get(String(row.itemId)) ?? "",
			scale: w.scale ?? 1,
			slot: w.slot,
			source: w.source,
			title: w.title,
			wear: weaponWear(w),
		});
	}
	return owned.sort(
		(a, b) =>
			rank(a.quality) - rank(b.quality) || a.title.localeCompare(b.title)
	);
}

interface PickRow {
	inventoryId?: ObjectId | null;
	preset: number;
	slot: number;
}

/** The copy a pick row stands for now, or null (the TF2 weapon). */
function resolvePick(
	row: PickRow,
	owned: readonly OwnedWeapon[]
): OwnedWeapon | null {
	const where = weaponOfSlotId(row.slot);
	if (!(where && row.inventoryId)) {
		return null;
	}
	const picked = String(row.inventoryId);
	return (
		owned.find(
			(w) =>
				w.inventoryId === picked &&
				w.classType === where.classType &&
				w.slot === where.slot
		) ?? null
	);
}

let classItems: ClassItems | null = null;

/**
 * Backpack icons of the weapons' TF2 item definitions, by "<class>:<defindex>".
 * Item data that is not set up or cannot be read now leaves them out; never throws.
 */
async function weaponIcons(
	owned: readonly OwnedWeapon[]
): Promise<Map<string, string>> {
	const icons = new Map<string, string>();
	const source = tf2JsonSource();
	if (!source.configured || owned.length === 0) {
		return icons;
	}
	classItems ??= createClassItems(source);
	const wanted = new Map<string, { cls: TfClass; defindex: number }>();
	for (const w of owned) {
		const cls = weaponClassOf(w.classType)?.id;
		if (cls) {
			wanted.set(`${cls}:${w.defindex}`, { cls, defindex: w.defindex });
		}
	}
	try {
		for (const [key, { cls, defindex }] of wanted) {
			// biome-ignore lint/performance/noAwaitInLoops: one parsed file per class, read once and kept
			const icon = (await classItems.item(cls, defindex))?.icon;
			if (icon) {
				icons.set(key, icon);
			}
		}
	} catch {
		// The item data cannot be read now: the weapons show their drawn art.
	}
	return icons;
}

/** GET /api/inventory/loadout/weapons: the copies and every preset's picks. */
export async function getWeaponLoadout(userId: Id): Promise<WeaponLoadout> {
	const [owned, rows] = await Promise.all([
		ownedWeapons(userId),
		LoadoutSlotModel.find({ slot: WEAPON_ROWS, userId }).lean(),
	]);
	const icons = await weaponIcons(owned);
	const copies: WeaponCopy[] = owned.map((w) => ({
		attrs: w.attrs,
		classType: w.classType,
		defindex: w.defindex,
		icon: icons.get(`${weaponClassOf(w.classType)?.id}:${w.defindex}`) ?? null,
		inventoryId: w.inventoryId,
		itemId: w.itemId,
		name: w.title,
		quality: w.quality,
		slot: w.slot,
		source: w.source,
		wear: w.wear,
	}));
	const presets = Array.from({ length: LOADOUT_PRESETS }, (_, preset) => ({
		picks: [] as WeaponPick[],
		preset,
	}));
	for (const row of rows) {
		const copy = resolvePick(row, owned);
		const target = presets[row.preset];
		if (copy && target) {
			target.picks.push({
				classType: copy.classType,
				inventoryId: copy.inventoryId,
				slot: copy.slot,
			});
		}
	}
	return { copies, presets };
}

function assertWeaponSlot(preset: number, classType: number, slot: number) {
	if (!Number.isInteger(preset) || preset < 0 || preset >= LOADOUT_PRESETS) {
		throw new InventoryError(400, "INVALID_PRESET", "Invalid loadout preset.");
	}
	const slotOk = Number.isInteger(slot) && slot >= 0 && slot <= 2;
	if (!(weaponClassOf(classType) && slotOk)) {
		throw new InventoryError(400, "INVALID_SLOT", "Invalid loadout slot.");
	}
}

/**
 * Pick a custom weapon copy for one class slot of a preset, or with null go
 * back to the player's own TF2 weapon there.
 */
export async function setWeapon(
	owner: Owner,
	preset: number,
	classType: number,
	slot: number,
	inventoryId: string | null
): Promise<{ pick: WeaponPick | null }> {
	assertWeaponSlot(preset, classType, slot);
	const slotId = weaponSlotId(classType, slot);
	if (inventoryId === null) {
		await LoadoutSlotModel.deleteOne({
			preset,
			slot: slotId,
			userId: owner.userId,
		});
		return { pick: null };
	}
	const copy = await InventoryItemModel.findOne(
		{ _id: inventoryId, userId: owner.userId },
		{ itemId: 1, weapon: 1, wrap: 1 }
	).lean();
	if (!copy) {
		throw itemNotFound();
	}
	assertNotWrapped(copy, "equipped");
	const { weapon } = copy;
	if (!weapon) {
		throw new InventoryError(
			400,
			"WRONG_SLOT",
			"Only a custom weapon goes in a weapon slot."
		);
	}
	if (weapon.classType !== classType || weapon.slot !== slot) {
		const cls = weaponClassOf(weapon.classType)?.name ?? "another";
		throw new InventoryError(
			400,
			"WRONG_SLOT",
			`This weapon is for the ${cls} ${weaponSlotLabel(weapon.slot)} slot.`
		);
	}
	await LoadoutSlotModel.updateOne(
		{ preset, slot: slotId, userId: owner.userId },
		{
			$set: {
				inventoryId: copy._id,
				itemId: copy.itemId,
				steamId: owner.steamId,
			},
		},
		{ upsert: true }
	);
	return { pick: { classType, inventoryId: String(copy._id), slot } };
}

/**
 * Take every pick of one copy away, in all presets: its class slots have the
 * TF2 weapon again. Call it in the transaction that removes the copy.
 */
export async function dropWeaponPicks(
	userId: Id,
	inventoryId: Id,
	session: mongoose.ClientSession
): Promise<void> {
	await LoadoutSlotModel.deleteMany({ inventoryId, userId }, { session });
}

/** The custom weapons a player's preset gives in game, one per class slot at most. */
export async function gameWeapons(
	userId: Id,
	preset: number
): Promise<GameWeapon[]> {
	const rows = await LoadoutSlotModel.find({
		preset,
		slot: WEAPON_ROWS,
		userId,
	}).lean();
	if (rows.length === 0) {
		return [];
	}
	const owned = await ownedWeapons(userId);
	const weapons: GameWeapon[] = [];
	for (const row of rows) {
		const w = resolvePick(row, owned);
		if (w) {
			weapons.push({
				attrs: w.attrs,
				classType: w.classType,
				defindex: w.defindex,
				durability: w.wear?.left ?? 0,
				entityClass: w.entityClass,
				inventoryId: w.inventoryId,
				maxDurability: w.wear?.max ?? 0,
				quality: w.quality,
				scale: w.scale,
				slot: w.slot,
				source: w.source,
				title: w.title,
			});
		}
	}
	return weapons;
}

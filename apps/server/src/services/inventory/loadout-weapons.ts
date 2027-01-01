// Weapons in the titan loadout (#1349), Renown-style: per preset, each class's
// primary, secondary and melee is the player's own TF2 weapon (no row) or one
// custom weapon copy they own (@hype/contracts/weapon-loadout). A pick is a
// store_loadout row of the class slot's weapon slot id (200-226) with the
// item definition (`itemId`, so pruneLoadout drops it once no copy is left)
// and the exact copy (`inventoryId`). A pick stands for that copy only: once
// it is gone (broken #1599, deleted, wrapped) the class slot has the TF2
// weapon again, never another copy of the same name, so a player's second one
// is not worn down without them asking for it.
// The game server reads the active preset's weapons (routes/game/domains/
// items.ts) and is told to read again by the store_loadout and
// store_inventory watches (services/game/items/index.ts, `loadout` section).
import {
	LOADOUT_PRESETS,
	PRESET_ID_MAX,
} from "@hype/contracts/loadout-presets";
import type { TfClass } from "@hype/contracts/tf2-creations/common";
import {
	GAME_WEAPON_WEAR_MAX,
	type GameWeapon,
	type GameWeaponWear,
	type WeaponCopy,
	type WeaponLoadout,
	type WeaponPick,
	type WeaponRobot,
	weaponClassOf,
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
import { ambientSession } from "@hype/db/lib/tx";

import { type ClassItems, createClassItems } from "../tf2/catalog/class-items";
import { tf2JsonSource } from "../tf2/catalog/source";
import { assertNotBroken, NOT_BROKEN } from "./broken";
import { InventoryError, itemNotFound } from "./errors";
import { inventoryCopies } from "./item-copies";
import { weaponStats } from "./item-stats";
import type { Owner } from "./items";
import { assertOwnPreset, readPresets } from "./presets/list";
import { RARITY_HIGH_FIRST } from "./queries";
import { type StoredFrom, weaponsFrom } from "./weapon-from";
import { heldStats, weaponBody } from "./weapon-held";
import { weaponRarity } from "./weapon-rarity";
import { moveWeaponPicks, WEAPON_ROWS, weaponPlaceOf } from "./weapon-slots";
import { assertNotWrapped, NOT_WRAPPED } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;
type Id = string | ObjectId;

/** A custom weapon copy as stored, with its definition's rarity. */
interface OwnedWeapon {
	attrs: { id: number; value: number }[];
	classType: number;
	defindex: number;
	entityClass: string;
	/** Where it dropped (#1652). */
	from: StoredFrom | null;
	inventoryId: string;
	itemId: string;
	quality: string;
	rarity: string;
	/** How often a kit repaired it (#1658). */
	repairs: number;
	robot: WeaponRobot | null;
	scale: number;
	serial: number | null;
	slot: number;
	source: string;
	tier: GameWeapon["tier"];
	title: string;
	wear: WeaponWear | null;
}

/** A stored attribute list as plain numbers. */
const plainAttrs = (
	attrs: readonly { id: number; value: number }[] | null | undefined
) => (attrs ?? []).map((a) => ({ id: Number(a.id), value: Number(a.value) }));

/** A custom weapon copy: the filter of the partial index that holds them. */
const IS_WEAPON = { "weapon.classType": { $exists: true } };

/**
 * Every custom weapon copy the user owns (broken ones and presents still
 * wrapped left out), rarest first; with `only`, just those of these copies.
 */
async function ownedWeapons(
	userId: Id,
	only?: readonly ObjectId[]
): Promise<OwnedWeapon[]> {
	const rows = await InventoryItemModel.find(
		{
			...(only ? { _id: { $in: only } } : {}),
			userId,
			...IS_WEAPON,
			...NOT_BROKEN,
			...NOT_WRAPPED,
		},
		{ itemId: 1, serial: 1, weapon: 1 }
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
			attrs: plainAttrs(w.attrs),
			classType: w.classType,
			defindex: w.defindex,
			entityClass: w.entityClass,
			from: w.from ?? null,
			inventoryId: String(row._id),
			itemId: String(row.itemId),
			quality: quality.get(String(row.itemId)) ?? "",
			rarity: weaponRarity(w),
			repairs: w.repairs ?? 0,
			robot: w.robot
				? {
						attrs: plainAttrs(w.robot.attrs),
						health: w.robot.health,
						model: w.robot.model,
						...(w.robot.name ? { name: w.robot.name } : {}),
						scale: w.robot.scale,
					}
				: null,
			scale: w.scale ?? 1,
			serial: row.serial ?? null,
			slot: w.slot,
			source: w.source,
			tier: w.tier ?? "base",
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
	const where = weaponPlaceOf(row.slot);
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
	const [owned, list, rows] = await Promise.all([
		ownedWeapons(userId),
		readPresets(userId),
		LoadoutSlotModel.find({ slot: WEAPON_ROWS, userId }).lean(),
	]);
	const [icons, marks, places] = await Promise.all([
		weaponIcons(owned),
		inventoryCopies(
			owned.map((w) => w.inventoryId),
			userId
		),
		weaponsFrom(owned.map((w) => w.from)),
	]);
	const copies: WeaponCopy[] = owned.map((w, i) => ({
		...marks.get(w.inventoryId),
		attrs: w.attrs,
		body: weaponBody(w),
		classType: w.classType,
		defindex: w.defindex,
		...(places[i] ? { from: places[i] } : {}),
		held: heldStats(w),
		icon: icons.get(`${weaponClassOf(w.classType)?.id}:${w.defindex}`) ?? null,
		inventoryId: w.inventoryId,
		itemId: w.itemId,
		name: w.title,
		quality: w.quality,
		serial: w.serial,
		slot: w.slot,
		source: w.source,
		stats: weaponStats(w),
		tier: w.tier,
		wear: w.wear,
	}));
	// A to H stay at their place, for pages and apps that read them by it.
	const ids = new Set([
		...Array.from({ length: LOADOUT_PRESETS }, (_, id) => id),
		...list.presets.map(({ id }) => id),
	]);
	const presets = [...ids].map((preset) => ({
		picks: [] as WeaponPick[],
		preset,
	}));
	const byId = new Map(presets.map((one) => [one.preset, one]));
	for (const row of rows) {
		const copy = resolvePick(row, owned);
		const target = byId.get(row.preset);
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
	if (!Number.isInteger(preset) || preset < 0 || preset > PRESET_ID_MAX) {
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
	inventoryId: string | null,
	session: mongoose.ClientSession | null = ambientSession()
): Promise<{ pick: WeaponPick | null }> {
	assertWeaponSlot(preset, classType, slot);
	const slotId = weaponSlotId(classType, slot);
	await moveWeaponPicks(owner.userId, session ?? undefined);
	if (inventoryId === null) {
		await LoadoutSlotModel.deleteOne({
			preset,
			slot: slotId,
			userId: owner.userId,
		}).session(session);
		return { pick: null };
	}
	await assertOwnPreset(owner.userId, preset, session ?? undefined);
	const copy = await InventoryItemModel.findOne(
		{ _id: inventoryId, userId: owner.userId },
		{ itemId: 1, weapon: 1, wrap: 1 }
	)
		.session(session)
		.lean();
	if (!copy) {
		throw itemNotFound();
	}
	assertNotWrapped(copy, "equipped");
	assertNotBroken(copy, "equipped");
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
				chosenAt: new Date(),
				inventoryId: copy._id,
				itemId: copy.itemId,
				steamId: owner.steamId,
			},
		},
		{ session: session ?? undefined, upsert: true }
	);
	return { pick: { classType, inventoryId: String(copy._id), slot } };
}

/**
 * Take every pick of one copy away, in all presets: its class slots have the
 * TF2 weapon again. Call it in the transaction that breaks the copy.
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
	const picked = rows.flatMap((row) => row.inventoryId ?? []);
	if (picked.length === 0) {
		return [];
	}
	const owned = await ownedWeapons(userId, picked);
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
				rarity: w.rarity,
				repairs: w.repairs,
				robot: w.robot,
				scale: w.scale,
				slot: w.slot,
				source: w.source,
				tier: w.tier,
				title: w.title,
			});
		}
	}
	return weapons;
}

/**
 * The wear of every weapon a kit repaired (#1658), changed last first, picked
 * or not: a game server that still has one from before its repair gets the new
 * number.
 */
export async function repairedWeapons(userId: Id): Promise<GameWeaponWear[]> {
	const rows = await InventoryItemModel.find(
		{ userId, "weapon.repairs": { $gte: 1 }, ...IS_WEAPON, ...NOT_BROKEN },
		{ weapon: 1 }
	)
		.sort({ updatedAt: -1 })
		.limit(GAME_WEAPON_WEAR_MAX)
		.lean();
	return rows.flatMap(({ _id, weapon }) => {
		const wear = weapon ? weaponWear(weapon) : null;
		return wear
			? [
					{
						durability: wear.left,
						inventoryId: String(_id),
						repairs: weapon?.repairs ?? 0,
					},
				]
			: [];
	});
}

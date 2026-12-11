// The name tags a player shows on the site: the two name tag slots of the
// active loadout preset (slot 3 before the name, slot 60 after it), resolved
// to the text and colour titan-chat prints (@hype/contracts/name-tags). A
// "random" slot shows the tag its last in-game roll picked (GameLoadoutRoll).
// One batched read per list of players; item names come from the in-memory
// catalog.
import type { NameSlot, NameTag, NameTags } from "@hype/contracts/name-tags";
import {
	NAME_TAG_SLOT,
	NAME_TAG_SLOT_KEY,
	tagFromItem,
} from "@hype/contracts/name-tags";
import {
	GameLoadoutRollModel,
	InventoryItemModel,
	LoadoutSlotModel,
	mongoose,
} from "@hype/db";

import { LOADOUT_PRESETS } from "./catalog";
import { storeCatalog } from "./catalog-cache";

type Id = string | mongoose.Types.ObjectId;

export interface NameTagOwner {
	/** Active loadout preset (`Profile.gameSettings.loadoutPreset`). */
	preset?: number | null;
	userId: Id;
}

const SIDES: NameSlot[] = ["front", "back"];
const SIDE_BY_SLOT = new Map<number, NameSlot>(
	SIDES.map((side) => [NAME_TAG_SLOT[side], side])
);

const presetOf = (value: number | null | undefined): number =>
	typeof value === "number" &&
	Number.isInteger(value) &&
	value >= 0 &&
	value < LOADOUT_PRESETS
		? value
		: 0;

/** Active preset from a lean profile's `gameSettings` (0 when unset). */
export const activeLoadoutPreset = (gameSettings: unknown): number =>
	presetOf(
		(gameSettings as { loadoutPreset?: number } | null | undefined)
			?.loadoutPreset
	);

/** Profile projection `loadNameTags` needs next to `userId`. */
export const NAME_TAG_PROFILE_FIELD = "gameSettings.loadoutPreset";

const rollId = (preset: number, side: NameSlot) =>
	`${preset}:${NAME_TAG_SLOT_KEY[side]}`;

type Worn = Map<string, Partial<Record<NameSlot, string>>>;

/**
 * What each player's two slots hold: an item id, per side. `rolled` holds
 * "<user>:<side>" for the sides a "random" slot filled from its last roll.
 */
async function wornItems(
	players: { preset: number; userId: mongoose.Types.ObjectId }[]
): Promise<{ rolled: Set<string>; worn: Worn }> {
	const worn: Worn = new Map();
	const rolled = new Set<string>();
	const slots = Object.values(NAME_TAG_SLOT);
	const rows = await LoadoutSlotModel.find(
		{
			$or: players.map((p) => ({
				preset: p.preset,
				slot: { $in: slots },
				userId: p.userId,
			})),
		},
		{ itemId: 1, preset: 1, slot: 1, userId: 1 }
	).lean();
	const randoms: { side: NameSlot; slot: string; userId: string }[] = [];
	for (const row of rows) {
		const side = SIDE_BY_SLOT.get(row.slot);
		if (!side) {
			continue;
		}
		const user = String(row.userId);
		if (row.itemId) {
			worn.set(user, { ...worn.get(user), [side]: String(row.itemId) });
		} else {
			randoms.push({ side, slot: rollId(row.preset ?? 0, side), userId: user });
		}
	}
	if (randoms.length === 0) {
		return { rolled, worn };
	}
	const rolls = await GameLoadoutRollModel.find(
		{
			$or: randoms.map((r) => ({
				slot: r.slot,
				userId: new mongoose.Types.ObjectId(r.userId),
			})),
		},
		{ inventoryId: 1, slot: 1, userId: 1 }
	).lean();
	const rowIds = rolls.map((r) => r.inventoryId).filter(Boolean);
	// As the game's loadout section: a roll counts while its copy is a favourite.
	const copies = await InventoryItemModel.find(
		{ _id: { $in: rowIds }, favourite: true },
		{ itemId: 1, userId: 1 }
	).lean();
	const copyById = new Map(copies.map((c) => [String(c._id), c]));
	for (const roll of rolls) {
		const copy = roll.inventoryId
			? copyById.get(String(roll.inventoryId))
			: undefined;
		const user = String(roll.userId);
		const side = randoms.find(
			(r) => r.userId === user && r.slot === roll.slot
		)?.side;
		// The rolled copy must still belong to the player.
		if (side && copy && String(copy.userId) === user) {
			worn.set(user, { ...worn.get(user), [side]: String(copy.itemId) });
			rolled.add(`${user}:${side}`);
		}
	}
	return { rolled, worn };
}

/** Pairs (user, item) the user still owns a copy of. */
async function ownedPairs(worn: Worn): Promise<Set<string>> {
	const pairs = [...worn].flatMap(([user, sides]) =>
		[...new Set(Object.values(sides))].map((item) => ({ item, user }))
	);
	if (pairs.length === 0) {
		return new Set();
	}
	const rows = await InventoryItemModel.find(
		{
			$or: pairs.map((p) => ({
				itemId: new mongoose.Types.ObjectId(p.item),
				userId: new mongoose.Types.ObjectId(p.user),
			})),
		},
		{ _id: 0, itemId: 1, userId: 1 }
	).lean();
	return new Set(rows.map((r) => `${r.userId}:${r.itemId}`));
}

/**
 * Name tags of each player's active preset, keyed by user id string. Players
 * who wear none are absent. A tag shows only while the player owns the item
 * and it is still a name tag. The same item never shows on both sides: when
 * a "random" slot rolled the tag the other slot holds, the rolled side gives
 * way (titan-chat does the same, nametags.sp).
 */
export async function loadNameTags(
	owners: Iterable<NameTagOwner>
): Promise<Map<string, NameTags>> {
	const players = [...owners]
		.filter((o) => mongoose.Types.ObjectId.isValid(String(o.userId)))
		.map((o) => ({
			preset: presetOf(o.preset),
			userId: new mongoose.Types.ObjectId(String(o.userId)),
		}));
	const result = new Map<string, NameTags>();
	if (players.length === 0) {
		return result;
	}
	const { rolled, worn } = await wornItems(players);
	if (worn.size === 0) {
		return result;
	}
	const [owned, catalog] = await Promise.all([
		ownedPairs(worn),
		storeCatalog([...worn.values()].flatMap((s) => Object.values(s))),
	]);
	for (const [user, sides] of worn) {
		const tag = (side: NameSlot): NameTag | null => {
			const id = sides[side];
			const item = id ? catalog.get(id) : undefined;
			if (!(id && item && owned.has(`${user}:${id}`))) {
				return null;
			}
			if (!item.type.includes("Name Tag")) {
				return null;
			}
			const shown = tagFromItem(item);
			return shown.text ? shown : null;
		};
		let front = tag("front");
		let back = tag("back");
		if (front && back && sides.front === sides.back) {
			if (rolled.has(`${user}:front`)) {
				front = null;
			} else {
				back = null;
			}
		}
		if (front || back) {
			result.set(user, { back, front });
		}
	}
	return result;
}

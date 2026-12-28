// The TF2 loadouts a player wears in game (#1726), as the game server reads
// them: every item with every field, looks only. A slot with a kept MvM
// weapon in the active preset is marked, because that weapon wins. The taunts
// come last, by their slot (#2014). What a random slot picks from is in
// ./tf2-random (#2285).

import {
	isKillCounter,
	strangeCounters,
	strangeItemParts,
} from "@hype/contracts/strange-counters";
import {
	type Loadout,
	loadoutContract,
} from "@hype/contracts/tf2-creations/loadout";
import {
	isStrangeWeapon,
	keptWeaponSlot,
} from "@hype/contracts/tf2-creations/loadout-item";
import { spellById } from "@hype/contracts/tf2-creations/spells";
import {
	GOLDEN_PAN,
	gameDefindex,
	goldWeapon,
} from "@hype/contracts/tf2-items/gold";
import { QUALITY_IDS } from "@hype/contracts/tf2-trading/item-spec";
import { paintById } from "@hype/contracts/tf2-trading/paints";
import { WEAPON_CLASSES, weaponClassOf } from "@hype/contracts/weapon-loadout";
import {
	type mongoose,
	Tf2CreationModel,
	Tf2LoadoutKillsModel,
} from "@hype/db";
import {
	TF2_LOADOUT_LIST_MAX,
	type Tf2LoadoutItem,
	type Tf2LoadoutsResponse,
	type Tf2SavedLoadoutsResponse,
} from "@hype/game-contract";

import { isFlagEnabled } from "../../core/flags";
import { gameWeapons } from "../../inventory/loadout-weapons";
import { wornLoadouts } from "../../tf2/creations/active";
import { IN_MY_LIST } from "../../tf2/creations/drafts";
import {
	titanTauntSlug,
	withoutLostTaunts,
} from "../../tf2/creations/titan-taunts";
import { randomSlots } from "./tf2-random";

type Id = string | mongoose.Types.ObjectId;
type Item = Loadout["Payload"]["items"][number];

const NO_QUALITY = -1;
const NO_STYLE = -1;
const GOLD_STYLE = 1;
/** TF2's Taunt: Kazotsky Kick, what a Titan taunt is without its model. */
const KAZOTSKY_KICK = 1157;
/** The most an item in the game can show. */
const COUNT_MAX = 2_000_000_000;

/** The number and style of an item, and whether it is Australium. A stock
 * weapon is gold or Festive only under its twin's number, and the Golden Frying
 * Pan gold only with its first style set. */
function gameLook(
	item: Item
): Pick<Tf2LoadoutItem, "australium" | "defindex" | "style"> {
	const { defindex, style } = item;
	if (titanTauntSlug(item)) {
		return { australium: false, defindex: KAZOTSKY_KICK, style: NO_STYLE };
	}
	const gold = item.australium ? goldWeapon(defindex) : undefined;
	if (gold) {
		return { australium: true, defindex: gold.defindex, style: GOLD_STYLE };
	}
	const unset = defindex === GOLDEN_PAN ? 0 : NO_STYLE;
	return {
		australium: false,
		defindex: gameDefindex(item),
		style: style ?? unset,
	};
}

/** The number of a taunt's slot; 0 for any other item. */
const placeOf = ({ place = 1, slot }: Item): number =>
	slot === "taunt" ? place : 0;

interface Counted {
	counts?: Record<string, number>;
	defindex: number;
	kills?: number;
}

/** What each of the player's Strange loadout items counted, by the game's item
 * number: kills (#1886), its parts and what it counts by itself (#1911). */
async function loadoutCounts(
	userId: Id,
	items: readonly Item[]
): Promise<Map<number, Counted>> {
	const strange = items.filter((item) => item.quality === "strange");
	if (strange.length === 0) {
		return new Map();
	}
	const rows = await Tf2LoadoutKillsModel.find(
		{
			defindex: { $in: strange.map(gameDefindex) },
			userId,
		},
		{ counts: 1, defindex: 1, kills: 1 }
	).lean<Counted[]>();
	return new Map(rows.map((row) => [row.defindex, row]));
}

function gameItem(
	item: Item,
	keptWeapon: boolean,
	counted: ReadonlyMap<number, Counted>
): Tf2LoadoutItem {
	const look = gameLook(item);
	const strange = item.quality === "strange";
	const own = strange ? counted.get(look.defindex) : undefined;
	const inGame = {
		defindex: look.defindex,
		parts: item.parts,
		slot: item.slot,
	};
	const count = (type: number) => ({
		count: Math.min(own?.counts?.[type] ?? 0, COUNT_MAX),
		type,
	});
	return {
		...look,
		counters: strange
			? strangeCounters(inGame).map((type) =>
					isKillCounter(type) ? { count: own?.kills ?? 0, type } : count(type)
				)
			: [],
		festive: item.festive ?? false,
		keptWeapon,
		kills: own?.kills ?? 0,
		killstreak: item.killstreak ?? 0,
		killstreaker: item.killstreaker ?? 0,
		paint: item.paint ?? 0,
		paint2: item.paint === undefined ? 0 : (paintById(item.paint)?.blu ?? 0),
		parts: isStrangeWeapon(item) ? strangeItemParts(inGame).map(count) : [],
		place: placeOf(item),
		quality: item.quality ? QUALITY_IDS[item.quality] : NO_QUALITY,
		sheen: item.sheen ?? 0,
		skin: item.skin ?? 0,
		slot: item.slot,
		spells: (item.spells ?? []).flatMap((id) => {
			const spell = spellById(id);
			return spell ? [{ attribute: spell.attribute, value: spell.value }] : [];
		}),
		titanTaunt: titanTauntSlug(item) ?? "",
		unusual: item.unusual ?? 0,
		wear: item.wear ?? 0,
	};
}

/** The preset's active loadouts; none while they are switched off everywhere. */
export async function gameTf2Loadouts(
	userId: Id,
	preset: number
): Promise<Tf2LoadoutsResponse> {
	if (!(await isFlagEnabled("wearLoadouts"))) {
		return { enabled: false, loadouts: [] };
	}
	const worn = await wornLoadouts(userId, preset);
	if (worn.length === 0) {
		return { enabled: true, loadouts: [] };
	}
	const weapons = await gameWeapons(userId, preset);
	const read = worn.flatMap(({ class: tfClass, record }) => {
		const classType = WEAPON_CLASSES.find(
			({ id }) => id === tfClass
		)?.classType;
		// Checked when it was saved; one the rules no longer allow stays off.
		const payload = loadoutContract.payload.safeParse(record.payload);
		if (!(classType && payload.success)) {
			return [];
		}
		const { items, random = [] } = payload.data as Loadout["Payload"];
		const kept = new Set(
			weapons
				.filter((weapon) => weapon.classType === classType)
				.map(({ slot }) => keptWeaponSlot(tfClass, slot))
		);
		return [
			{
				classType,
				items: items.toSorted((a, b) => placeOf(a) - placeOf(b)),
				kept,
				name: record.name,
				random,
				slug: record.slug,
				tfClass,
			},
		];
	});
	const picked = await Promise.all(
		(await withoutLostTaunts(userId, read)).map(async (loadout) => ({
			...loadout,
			...(await randomSlots(userId, loadout)),
		}))
	);
	const counted = await loadoutCounts(
		userId,
		picked.flatMap(({ items, slots }) => [
			...items,
			...slots.flatMap((one) => one.items),
		])
	);
	const loadouts = picked.map(
		({ classType, items, kept, name, pools, slots, slug }) => ({
			classType,
			items: items.map((item) => gameItem(item, kept.has(item.slot), counted)),
			name,
			pools,
			random: slots.map((one) => {
				const keptWeapon = kept.has(one.slot);
				return {
					...one,
					items: one.items.map((item) => ({
						...gameItem(item, keptWeapon, counted),
						pick: item.defindex,
					})),
					keptWeapon,
				};
			}),
			slug,
		})
	);
	return { enabled: true, loadouts };
}

/** The player's own loadouts of one class, last edited first; the one the
 * preset wears is marked, and is there also when nobody saved it yet. */
export async function savedTf2Loadouts(
	userId: Id,
	classType: number,
	preset: number
): Promise<Tf2SavedLoadoutsResponse> {
	const tfClass = weaponClassOf(classType)?.id;
	const worn = await wornLoadouts(userId, preset);
	const rows: { name: string; slug: string }[] = await Tf2CreationModel.find(
		{
			$or: [
				...IN_MY_LIST.$or,
				{ _id: { $in: worn.map(({ record }) => record._id) } },
			],
			kind: loadoutContract.kind,
			"payload.class": tfClass,
			userId,
		},
		{ name: 1, slug: 1 }
	)
		.sort({ updatedAt: -1, _id: -1 })
		.limit(TF2_LOADOUT_LIST_MAX)
		.lean();
	// The one in use is in the list also when it was edited long ago (#4288).
	const inUse = worn.find((one) => one.class === tfClass)?.record;
	if (inUse && !rows.some(({ slug }) => slug === inUse.slug)) {
		rows.splice(TF2_LOADOUT_LIST_MAX - 1, 1, inUse);
	}
	const active = new Set(worn.map(({ record }) => record.slug));
	return {
		loadouts: rows.map(({ name, slug }) => ({
			active: active.has(slug),
			name,
			slug,
		})),
	};
}

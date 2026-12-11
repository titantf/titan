// What each class of a player has equipped in TF2 itself, as the routes
// answer it (@hype/contracts/tf2-steam). The backpack comes from the one
// Steam module (./reader.ts: cache per SteamID, call budget, timeouts), which
// keeps only the equipped items for this read. @hype/tf-equipped turns
// Steam's item list into what each class wears; the site's TF2 item data
// then names each item and gives its slot and icon. An item or an unusual
// effect the item data does not know is left out, so every item answered can
// be drawn by the stage and saved as a loadout.

import type { TfClass } from "@hype/contracts/tf2-creations/common";
import { TF_CLASSES } from "@hype/contracts/tf2-creations/common";
import type { LoadoutSlot } from "@hype/contracts/tf2-creations/loadout-item";
import { WEAPON_SLOTS } from "@hype/contracts/tf2-creations/loadout-item";
import type {
	EquippedItem,
	EquippedPosition,
	PlayerEquipped,
} from "@hype/contracts/tf2-steam";
import { equippedNameSchema } from "@hype/contracts/tf2-steam";
import type { ClassLoadout, WornItem } from "@hype/tf-equipped";
import {
	fromPlayerItems,
	LOADOUT_POSITIONS,
	PLAYER_ITEMS_STATUS,
} from "@hype/tf-equipped";

import type { ClassItem, ClassItems } from "../catalog/class-items";
import type { SteamReader } from "./reader";

export interface EquippedReaderOptions {
	/** The site's TF2 item data. */
	items: ClassItems;
	/** The Steam module to read through. */
	steam: SteamReader;
}

export interface ReadEquippedOptions {
	/** Ask Steam again unless the last read is under a minute old. */
	refresh?: boolean;
}

export type EquippedReader = (
	steamId: string,
	options?: ReadEquippedOptions
) => Promise<PlayerEquipped>;

type Classes = PlayerEquipped["classes"];

/** Every class with nothing equipped; the type checker holds the list to TF_CLASSES. */
const noItems = (): Classes => ({
	demoman: [],
	engineer: [],
	heavy: [],
	medic: [],
	pyro: [],
	scout: [],
	sniper: [],
	soldier: [],
	spy: [],
});

/** The answer for a player whose items cannot be shown. */
export function nothingEquipped(
	steamId: string,
	fetchedAt: Date
): PlayerEquipped {
	return {
		classes: noItems(),
		fetchedAt: fetchedAt.toISOString(),
		private: true,
		stale: false,
		steamId,
	};
}

/** Only the fields that are set, so answers stay small. */
function compact<T extends object>(value: T): T {
	return Object.fromEntries(
		Object.entries(value).filter(([, field]) => field !== undefined)
	) as T;
}

/**
 * The player's name tag as Steam has it, or nothing when it is not plain
 * text: a tag that holds HTML or a control character is left out, never
 * answered.
 */
function plainCustomName(name: string | undefined): string | undefined {
	if (name === undefined) {
		return undefined;
	}
	const parsed = equippedNameSchema.safeParse(name);
	return parsed.success ? parsed.data : undefined;
}

async function equippedItem(
	worn: WornItem,
	position: EquippedPosition,
	known: ClassItem,
	items: ClassItems
): Promise<EquippedItem> {
	const unusualName =
		worn.effect === undefined ? undefined : await items.effectName(worn.effect);
	// Australium and Festive are a loadout's weapon attributes only.
	const weapon = WEAPON_SLOTS.includes(known.slot);
	const teamPaint = worn.paint && worn.paint.blu !== worn.paint.red;
	return compact<EquippedItem>({
		australium: weapon && worn.australium ? true : undefined,
		customName: plainCustomName(worn.customName),
		defindex: worn.defindex,
		festive: weapon && worn.festivized ? true : undefined,
		icon: known.icon,
		killstreak: worn.killstreak,
		name: known.name,
		paint: worn.paint?.red,
		paintBlu: teamPaint ? worn.paint?.blu : undefined,
		position,
		quality: worn.quality,
		sheen: worn.sheen,
		slot: known.slot,
		style: worn.style,
		unusual: unusualName === undefined ? undefined : worn.effect,
		unusualName,
	});
}

/**
 * One class's items in loadout order. A loadout holds each item once and one
 * item per weapon slot; whatever breaks that (the item data naming another
 * slot than Steam's position) keeps the first item only.
 */
async function classItems(
	tfClass: TfClass,
	loadout: ClassLoadout,
	items: ClassItems
): Promise<EquippedItem[]> {
	const answer: EquippedItem[] = [];
	const weaponSlots = new Set<LoadoutSlot>();
	const defindexes = new Set<number>();
	for (const position of LOADOUT_POSITIONS) {
		const worn = loadout[position];
		if (!worn || defindexes.has(worn.defindex)) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: the item data is in memory after the first read, and order matters
		const known = await items.item(tfClass, worn.defindex);
		if (!known || weaponSlots.has(known.slot)) {
			continue;
		}
		if (known.slot !== "cosmetic") {
			weaponSlots.add(known.slot);
		}
		defindexes.add(worn.defindex);
		answer.push(await equippedItem(worn, position, known, items));
	}
	return answer;
}

/**
 * A reader of what players have equipped. It throws a Tf2SteamError
 * (./errors.ts) or Tf2CatalogUnavailable; a private backpack is an answer
 * with `private: true`, not an error.
 */
export function createEquippedReader({
	items,
	steam,
}: EquippedReaderOptions): EquippedReader {
	return async (steamId, { refresh = false } = {}) => {
		const read = await steam.playerItems(steamId, {
			refresh,
			scope: "equipped",
		});
		if (read.private) {
			return nothingEquipped(steamId, read.fetchedAt);
		}
		const worn = fromPlayerItems(
			{ result: { items: read.items, status: PLAYER_ITEMS_STATUS.ok } },
			{ fetchedAt: read.fetchedAt, steamId }
		);
		const classes = noItems();
		for (const tfClass of TF_CLASSES) {
			// biome-ignore lint/performance/noAwaitInLoops: nine classes, read from memory after the first
			classes[tfClass] = await classItems(
				tfClass,
				worn.classes[tfClass],
				items
			);
		}
		return {
			classes,
			fetchedAt: worn.fetchedAt,
			private: false,
			stale: read.stale,
			steamId,
		};
	};
}

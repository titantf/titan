// The title a player wears (#945): the item in the Title slot (77) of their
// active loadout preset, and nothing else. An empty slot means no title.
// Every place that shows a title (the game tag, the level HUD, the chip next
// to names on the site) reads it from here.
//
// The slot remembers the item definition (like every loadout slot); the
// player must still own a copy of it. Ended, revoked, sold or traded copies
// leave the inventory, so they never count. A Paint Can's colour (#1357) on
// the worn copy replaces the item's own, and an Unusual copy (#1449) brings
// its effect: the worn copy is an Unusual one before the others, then the
// player's most recently painted copy of the item, else their first.
//
// `equippedTitles` / `equippedTitleOf` read the database. The site's player
// references are built by synchronous mappers, so every worn title is also
// kept in memory (`wornTitleOf`), reloaded every 30 seconds by the request
// middleware (titles/holders.ts) and by code outside a request that awaits
// `loadEquippedTitleCache()`. `forgetEquippedTitle` drops a player's entry
// after a change of their title slot or their active preset (inventory
// loadout services), so the next read shows it.
import {
	type ItemPaint,
	paintColour,
	paintGradient,
} from "@hype/contracts/item-paint";
import { normalizeQuality, qualityHex } from "@hype/contracts/items";
import {
	TITLE_ITEM_TYPE,
	TITLE_SLOT_ID,
	titleText,
} from "@hype/contracts/player-titles";
import { liftForGame } from "@hype/contracts/title-colour";
import {
	formatTitleGradient,
	titleGradientOf,
} from "@hype/contracts/title-gradient";
import { unusualView } from "@hype/contracts/unusual-effect-list";
import type { UnusualEffectView } from "@hype/contracts/unusual-effects";
import {
	cleanItemName,
	InventoryItemModel,
	LoadoutSlotModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

export interface EquippedTitle {
	/** Colour as picked, "RRGGBB": the item's own colour, else its rarity's. */
	color: string;
	/** Colour the game draws, "RRGGBB" (lifted to read on black). */
	gameColor: string;
	/**
	 * Gradient spec (#1343, contracts/title-gradient.ts): a gradient paint on
	 * the worn copy (#1357), the key's preset (Titan+, a title of the day) or
	 * the item's own spec in `function`. Absent on a solid title.
	 */
	gradient?: string;
	/**
	 * The worn copy: of several an Unusual one, then the most recently painted
	 * one, else the first.
	 */
	inventoryId: string;
	/** The store item. */
	itemId: string;
	/** Registry key of a role or result title ("plus"); absent on other titles. */
	key?: string;
	/** The words shown ("Admin", not "Title: Admin"). */
	name: string;
	/** The effect of an Unusual copy (#1449); absent on a normal one. */
	unusual?: UnusualEffectView;
}

interface TitleItem {
	_id: ObjectId;
	function?: string | null;
	name?: string | null;
	quality?: string | null;
	titleKey?: string | null;
}

interface SlotRow {
	itemId: ObjectId;
	preset?: number | null;
	userId: ObjectId;
}

const HEX_COLOUR = /^#?([0-9a-f]{6})$/i;
/** Rarity colour of an item without a known rarity (Common's grey). */
const FALLBACK_COLOUR = "7E7E7E";

/** The colour a title item shows on the site, "RRGGBB". */
export function titleItemColour(item: {
	function?: string | null;
	quality?: string | null;
}): string {
	const own = HEX_COLOUR.exec((item.function ?? "").trim())?.[1];
	if (own) {
		return own.toUpperCase();
	}
	const quality = normalizeQuality(item.quality);
	return quality ? qualityHex(quality) : FALLBACK_COLOUR;
}

/**
 * A title item as shown, for the copy `inventoryId`. That copy's `paint`
 * (#1357) replaces the item's colour and gradient; `unusual` is its effect
 * (#1449).
 */
export function toEquippedTitle(
	item: TitleItem,
	inventoryId: string,
	paint: ItemPaint | null = null,
	unusual: UnusualEffectView | null = null
): EquippedTitle {
	const painted = paint ? paintColour(paint) : "";
	const color = painted || titleItemColour(item);
	const gradient =
		paint && painted
			? paintGradient(paint)
			: titleGradientOf({ gradient: item.function, key: item.titleKey });
	return {
		color,
		gameColor: liftForGame(color) ?? color,
		...(gradient ? { gradient: formatTitleGradient(gradient) } : {}),
		inventoryId,
		itemId: String(item._id),
		...(item.titleKey ? { key: item.titleKey } : {}),
		name: titleText(cleanItemName(item.name ?? "")),
		...(unusual ? { unusual } : {}),
	};
}

const toObjectIds = (userIds: string[]): ObjectId[] =>
	[...new Set(userIds.map(String))]
		.filter((id) => mongoose.isValidObjectId(id))
		.map((id) => new mongoose.Types.ObjectId(id));

// Every read below passes `session: undefined`: it must never join the
// ambient transaction of a game event (packages/db/src/lib/tx.ts), since the
// cache it fills is shared by every request.
const OUTSIDE_TX = { session: undefined };

/** Title slot rows holding an item: of `users`, or of everyone. */
function titleSlotRows(users?: ObjectId[]): Promise<SlotRow[]> {
	return LoadoutSlotModel.find(
		{
			itemId: { $ne: null },
			slot: TITLE_SLOT_ID,
			...(users ? { userId: { $in: users } } : {}),
		},
		{ itemId: 1, preset: 1, userId: 1 },
		OUTSIDE_TX
	).lean<SlotRow[]>();
}

/** userId → the item id in the Title slot of their active preset. */
async function wornItemIds(slots: SlotRow[]): Promise<Map<string, string>> {
	const worn = new Map<string, string>();
	if (slots.length === 0) {
		return worn;
	}
	const users = [...new Set(slots.map((s) => String(s.userId)))];
	const profiles = await ProfileModel.find(
		{ userId: { $in: toObjectIds(users) } },
		{ "gameSettings.loadoutPreset": 1, userId: 1 },
		OUTSIDE_TX
	).lean<
		{ gameSettings?: { loadoutPreset?: number | null }; userId: ObjectId }[]
	>();
	const active = new Map(
		profiles.map((p) => [String(p.userId), p.gameSettings?.loadoutPreset ?? 0])
	);
	for (const slot of slots) {
		const userId = String(slot.userId);
		if ((slot.preset ?? 0) === (active.get(userId) ?? 0)) {
			worn.set(userId, String(slot.itemId));
		}
	}
	return worn;
}

/** A copy of a worn title, with its paint (#1357) and effect (#1449). */
interface CopyRow {
	_id: ObjectId;
	itemId: ObjectId;
	paint?: { at?: Date | null; key: string; spec: string } | null;
	unusual?: number | null;
	userId: ObjectId;
}

/** When the copy was painted, ms (-1 when it is not painted). */
const paintedAt = (copy: CopyRow): number =>
	copy.paint?.key && copy.paint.spec
		? new Date(copy.paint.at ?? 0).getTime()
		: -1;

/** Whether `copy` is worn rather than `kept`: Unusual first, then the newest paint. */
const wornBefore = (copy: CopyRow, kept: CopyRow): boolean => {
	const unusual = Number(Boolean(copy.unusual)) - Number(Boolean(kept.unusual));
	return unusual === 0 ? paintedAt(copy) > paintedAt(kept) : unusual > 0;
};

/** The worn titles of the slot rows `slots`, by user id. */
async function resolveWorn(
	slots: SlotRow[]
): Promise<Map<string, EquippedTitle>> {
	const result = new Map<string, EquippedTitle>();
	const worn = await wornItemIds(slots);
	if (worn.size === 0) {
		return result;
	}
	const itemIds = toObjectIds([...worn.values()]);
	const [items, copies] = await Promise.all([
		StoreItemModel.find(
			{ _id: { $in: itemIds }, type: TITLE_ITEM_TYPE },
			{ function: 1, name: 1, quality: 1, titleKey: 1 },
			OUTSIDE_TX
		).lean<TitleItem[]>(),
		InventoryItemModel.find(
			{
				itemId: { $in: itemIds },
				quantity: { $ne: 0 },
				userId: { $in: toObjectIds([...worn.keys()]) },
			},
			{ itemId: 1, paint: 1, unusual: 1, userId: 1 },
			OUTSIDE_TX
		)
			.sort({ _id: 1 })
			.lean<CopyRow[]>(),
	]);
	const itemById = new Map(items.map((item) => [String(item._id), item]));
	const wornCopy = new Map<string, CopyRow>();
	for (const copy of copies) {
		const key = `${String(copy.userId)}:${String(copy.itemId)}`;
		const kept = wornCopy.get(key);
		if (!kept || wornBefore(copy, kept)) {
			wornCopy.set(key, copy);
		}
	}
	for (const [userId, itemId] of worn) {
		const item = itemById.get(itemId);
		const copy = wornCopy.get(`${userId}:${itemId}`);
		if (item && copy) {
			const paint =
				copy.paint?.key && copy.paint.spec
					? { key: copy.paint.key, spec: copy.paint.spec }
					: null;
			result.set(
				userId,
				toEquippedTitle(
					item,
					String(copy._id),
					paint,
					unusualView(copy.unusual)
				)
			);
		}
	}
	return result;
}

/**
 * The titles `userIds` wear now, by user id. Players without one (empty
 * slot, a copy they no longer own, an item that is not a title) are left
 * out. Four queries whatever the number of players.
 */
export async function equippedTitles(
	userIds: string[]
): Promise<Map<string, EquippedTitle>> {
	const users = toObjectIds(userIds);
	if (users.length === 0) {
		return new Map();
	}
	return await resolveWorn(await titleSlotRows(users));
}

/** The title `userId` wears now, or null. */
export async function equippedTitleOf(
	userId: unknown
): Promise<EquippedTitle | null> {
	const key = String(userId);
	return (await equippedTitles([key])).get(key) ?? null;
}

/* --------------------------------- cache ----------------------------------- */

export const EQUIPPED_TTL_MS = 30_000;
/**
 * A forget made inside a transaction may run before its commit, and a reload
 * in between would read the old slot. A second forget this much later makes
 * the next read load the committed state.
 */
const SETTLE_MS = 2000;

interface Cache {
	/** 0 = stale: the next `loadEquippedTitleCache` reloads. */
	loadedAt: number;
	worn: Map<string, EquippedTitle>;
}

let cache: Cache | null = null;
let loading: Promise<Cache> | null = null;
/** Bumped by every forget: a reload that started before one is kept stale. */
let generation = 0;

async function loadCache(at: number): Promise<Cache> {
	const started = generation;
	const worn = await resolveWorn(await titleSlotRows());
	return { loadedAt: started === generation ? at : 0, worn };
}

const isFresh = (at: number): boolean =>
	cache !== null &&
	cache.loadedAt > 0 &&
	Math.abs(at - cache.loadedAt) < EQUIPPED_TTL_MS;

/**
 * Every worn title in memory, reloaded when older than 30 seconds or after a
 * forget (one reload at a time). Awaited by the request middleware and by
 * code outside a request before it calls `wornTitleOf`.
 */
export async function loadEquippedTitleCache(
	now: Date = new Date()
): Promise<void> {
	const at = now.getTime();
	if (isFresh(at)) {
		return;
	}
	if (!loading) {
		loading = loadCache(at)
			.then((loaded) => {
				cache = loaded;
				return loaded;
			})
			.finally(() => {
				loading = null;
			});
	}
	await loading;
}

/** The title `userId` wears, from memory (see the header). Null without one. */
export function wornTitleOf(userId: unknown): EquippedTitle | null {
	if (!(cache && userId)) {
		return null;
	}
	return cache.worn.get(String(userId)) ?? null;
}

function markStale(userId: string | null): void {
	generation += 1;
	if (cache) {
		cache.loadedAt = 0;
		if (userId) {
			cache.worn.delete(userId);
		}
	}
}

/**
 * Forget what `userId` wears: after any change of their title slot (equip,
 * None, a removed copy) or of their active preset. The next read reloads.
 */
export function forgetEquippedTitle(userId: unknown): void {
	const key = userId ? String(userId) : null;
	markStale(key);
	const timer = setTimeout(() => markStale(key), SETTLE_MS);
	timer.unref?.();
}

/** Drop the whole cache (tests). */
export function clearEquippedTitleCache(): void {
	generation += 1;
	cache = null;
}

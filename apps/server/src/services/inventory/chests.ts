// use_chest.php and craft_set.php: open a chest (one random drop, 3% chance of
// the next rarity; two rolls with a Golden Key; both of two rolls from a Time
// Capsule, ./time-capsule.ts; a title or building title can
// come out Unusual, ./unusual.ts; a paintable item
// painted, ./found-paint.ts; a plain chest can give a weapon with random
// stats instead, ./random-weapons) and craft a full trading-card series into
// supply crates.
import type { ChestResult, CraftReward } from "@hype/contracts/inventory";
import { qualityRankOf } from "@hype/contracts/item-history";
import type { ItemPaint } from "@hype/contracts/item-paint";
import { type StoreItem, StoreItemModel } from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";
import type { KeptWeapon } from "@hype/game-contract";
import { maybeDropSet } from "../chemistry/sources";
import {
	type HoldCopy,
	latestHold,
	type MadeFrom,
	madeFrom,
} from "../market/item-hold";
import { shareCardSet } from "../social/moment-events-more";
import { betterRoll } from "./better-roll";
import {
	CARD_SERIES,
	CHEST_UPGRADE_THRESHOLD,
	DROP_EXCLUDED_FUNCTION_RE,
	legacyIdFilter,
	nextRarity,
	SEASONAL_CHESTS,
	toItemDefView,
} from "./catalog";
import { assertNotCollectable } from "./collectables";
import { poolOf } from "./drop-pool";
import { InventoryError } from "./errors";
import { itemRefs, recordUnboxed } from "./found";
import { rollPaint } from "./found-paint";
import { assertNoGoldenKey, takeGoldenKey } from "./golden-key";
import { inventoryCopies, withCopy } from "./item-copies";
import { endCopy } from "./item-gateway";
import {
	type ClientSession,
	consumeAndRelease,
	grantItems,
	type Id,
	loadOwned,
	type Owner,
	pickRandomItem,
	type StoreItemDoc,
} from "./items";
import { ensureKeptWeaponDef } from "./kept-weapon-def";
import { pruneLoadout } from "./loadout";
import { chestWeapons } from "./random-weapons/chest";
import { chance, rollRandomWeapon } from "./random-weapons/roll";
import { getRandomWeaponSettings } from "./random-weapons/settings";
import { craftedBefore } from "./repeat-sets";
import { sortSpec } from "./sort";
import { openSupplyCrate } from "./supply-crate";
import {
	assertCapsuleReady,
	rollsRarity,
	TIME_CAPSULE_FUNCTION,
	TIME_CAPSULE_ID,
} from "./time-capsule";
import { rollUnusual } from "./unusual";
import type { UseOrigin } from "./use";
import { droppableFilter } from "./variants";
import { assertNotWrapped, NOT_WRAPPED } from "./wrapped";

/* --------------------------------- chests --------------------------------- */

/** Base drop filter: no gift cards / EXP packs / fragments, nothing `isNeverDropped`. */
const dropBase = () => ({
	function: { $not: DROP_EXCLUDED_FUNCTION_RE },
	...droppableFilter(),
});

/** Candidate filter for a chest (use_chest.php), or null if it cannot be opened. */
export function chestDropFilter(
	chest: { function?: string | null; quality?: string | null },
	upgrade: boolean
): Record<string, unknown> | null {
	const fn = chest.function ?? "";
	if (rollsRarity(fn)) {
		const quality = upgrade
			? nextRarity(chest.quality ?? "Common")
			: (chest.quality ?? "Common");
		return {
			...dropBase(),
			// A Time Capsule never holds another one (#935).
			...(fn === TIME_CAPSULE_FUNCTION
				? { legacyId: { $ne: TIME_CAPSULE_ID } }
				: {}),
			price: { $ne: 0 },
			quality: quality === "Titanium" ? "__none__" : quality,
		};
	}
	const seasonal = SEASONAL_CHESTS[fn];
	if (seasonal) {
		return { $and: [dropBase(), legacyIdFilter(seasonal)] };
	}
	return null;
}

/**
 * True for a chest that can roll the next rarity. A Legendary chest has none:
 * its next rarity is Legendary again, so it has one pool and no upgrade (#2419).
 */
export function rollsNextRarity(chest: {
	function?: string | null;
	quality?: string | null;
}): boolean {
	const quality = chest.quality ?? "Common";
	return rollsRarity(chest.function) && nextRarity(quality) !== quality;
}

/** What `openChest` grants for a roll. */
interface GrantedRoll {
	/** The paint a paintable item came out with (#309). */
	paint?: ItemPaint;
	reward: StoreItemDoc;
	unusual?: number;
	upgraded: boolean;
	/** The weapon with random stats it gave (#1838); `reward` is its definition. */
	weapon?: KeptWeapon;
}

/** The weapon with random stats this roll gives instead of an item, or null (#1838). */
async function rollWeapon(
	chest: Pick<StoreItem, "function" | "quality">,
	session: ClientSession
): Promise<GrantedRoll | null> {
	if (chest.function !== "Chest") {
		return null;
	}
	const settings = await getRandomWeaponSettings(session);
	const odds = chestWeapons(chest, settings);
	if (!(odds && chance(odds.chancePct))) {
		return null;
	}
	const weapon = rollRandomWeapon({
		settings,
		source: "chest",
		tiers: odds.tiers,
	});
	const def = await ensureKeptWeaponDef(weapon, session);
	const reward = await StoreItemModel.findById(def._id, null, {
		session,
	}).lean<StoreItemDoc>();
	return reward && { reward, upgraded: false, weapon };
}

/**
 * One roll of a chest: its own upgrade chance, one random item, and for a
 * title or building title the chance that it is Unusual. A weapon with random
 * stats takes the place of the item, so the items keep their share between
 * each other.
 */
async function rollChest(
	chest: Pick<StoreItem, "function" | "quality">,
	session: ClientSession,
	copy: HoldCopy
): Promise<GrantedRoll> {
	// rand(1, 100) > 97
	const upgraded =
		rollsNextRarity(chest) && randomInt(1, 101) > CHEST_UPGRADE_THRESHOLD;
	const filter = chestDropFilter(chest, upgraded);
	if (!filter) {
		throw new InventoryError(400, "NOT_A_CHEST", "This item cannot be opened.");
	}
	const reward = await pickRandomItem(poolOf(filter, copy), session);
	if (!reward) {
		throw new InventoryError(
			400,
			"CHEST_EMPTY",
			"This chest has no possible contents right now. It was not consumed."
		);
	}
	const weapon = await rollWeapon(chest, session);
	return (
		weapon ?? {
			paint: rollPaint(reward),
			reward,
			unusual: rollUnusual(reward),
			upgraded,
		}
	);
}

/** The opening a roll belongs to. */
interface Opening {
	chestItemId: StoreItemDoc["_id"];
	/** What the new copies keep of the chest (#483, #2038). */
	from: MadeFrom;
	inventoryId: Id;
	origin: UseOrigin;
}

/** Gives the item of one roll to the owner: the new copy as the result shows it. */
async function grantRoll(
	owner: Owner,
	{ paint, reward, unusual, upgraded, weapon }: GrantedRoll,
	{ chestItemId, from, inventoryId, origin }: Opening,
	session: ClientSession
): Promise<ChestResult> {
	const newIds = await grantItems(owner, reward._id, 1, session, {
		cause: {
			origin: "chest",
			ref: { id: inventoryId, type: "InventoryItem" },
			server: origin.server,
			sourceItemId: chestItemId,
		},
		...from,
		paint,
		unusual,
		weapon,
	});
	// The player watches it open there, so the found-items entry is seen.
	await recordUnboxed(
		owner,
		itemRefs(newIds, reward._id),
		origin.surface ?? "web",
		session
	);
	const [newId] = newIds;
	// The new copy: its level (#852), effect, serial and styles.
	const copies = await inventoryCopies(newIds, owner.userId, session);
	const copy = copies.get(String(newId));
	return {
		chestId: String(inventoryId),
		inventoryId: String(newId),
		item: withCopy(toItemDefView(reward), copy),
		level: copy?.level ?? null,
		unusual: copy?.unusual ?? null,
		upgraded,
	};
}

/**
 * use_chest.php: consume the chest and grant one random item (3% chance of
 * next rarity). A waiting Golden Key is used up in the same transaction: the
 * chest rolls twice and the better item is granted. A Time Capsule (#935) rolls
 * twice and gives both; before its time it is refused. `origin.surface`: where
 * the player watches it open. `joined`: the transaction it is part of.
 */
export function openChest(
	owner: Owner,
	inventoryId: Id,
	origin: UseOrigin = {},
	joined?: ClientSession
): Promise<ChestResult> {
	const open = async (session: ClientSession): Promise<ChestResult> => {
		const { item: chest, row } = await loadOwned(owner, inventoryId, session);
		assertNotCollectable(chest, "chest");
		assertNotWrapped(row, "opened");
		assertCapsuleReady(chest.function, row);
		if (origin.auto) {
			await assertNoGoldenKey(owner, session);
		}
		const capsule = chest.function === TIME_CAPSULE_FUNCTION;
		let roll = await rollChest(chest, session, row);
		const second = capsule ? await rollChest(chest, session, row) : null;
		let goldenKey: ChestResult["goldenKey"] = null;
		if (!capsule && (await takeGoldenKey(owner, session))) {
			const again = await rollChest(chest, session, row);
			const kept = betterRoll(roll, again);
			goldenKey = {
				other: toItemDefView((kept === roll ? again : roll).reward),
			};
			roll = kept;
		}
		const used = await consumeAndRelease(
			owner,
			inventoryId,
			chest._id,
			session,
			{ event: "used", via: "opened" }
		);
		const from = madeFrom([used]);
		const opening = { chestItemId: chest._id, from, inventoryId, origin };
		const main = await grantRoll(owner, roll, opening, session);
		const bonus = second && (await grantRoll(owner, second, opening, session));
		// Rare bonus Chemistry Set (CHEMISTRY_RULES.chestDrop), same transaction.
		const chemistrySet = await maybeDropSet(owner, chest, session, from);
		return { ...main, bonus, chemistrySet, goldenKey };
	};
	return withTransaction(open, { session: joined });
}

/** Chests that share one transaction, so one wait for the disk (#1467). */
const CHESTS_PER_COMMIT = 10;

interface OpenedChests {
	errors: { code: string; id: string; message: string }[];
	results: ChestResult[];
}

/**
 * Opens `ids` in order. Each commit waits for the disk, up to seconds while it
 * is busy, so CHESTS_PER_COMMIT chests share one. When one of them is refused,
 * nothing of that group is kept and its chests are opened one by one: the
 * refused one is reported and the others still open.
 */
export async function openChests(
	owner: Owner,
	ids: string[]
): Promise<OpenedChests> {
	const opened: OpenedChests = { errors: [], results: [] };
	for (let i = 0; i < ids.length; i += CHESTS_PER_COMMIT) {
		const group = ids.slice(i, i + CHESTS_PER_COMMIT);
		// biome-ignore lint/performance/noAwaitInLoops: groups are opened in order
		const results = await openTogether(owner, group);
		if (results) {
			opened.results.push(...results);
		} else {
			await openOneByOne(owner, group, opened);
		}
	}
	return opened;
}

/** The whole group in one transaction, or null (nothing opened) when a chest is refused. */
async function openTogether(
	owner: Owner,
	ids: string[]
): Promise<ChestResult[] | null> {
	try {
		return await withTransaction(async (session) => {
			const results: ChestResult[] = [];
			for (const id of ids) {
				// biome-ignore lint/performance/noAwaitInLoops: one transaction runs one query at a time
				results.push(await openChest(owner, id, {}, session));
			}
			return results;
		});
	} catch (error) {
		if (error instanceof InventoryError) {
			return null;
		}
		throw error;
	}
}

async function openOneByOne(
	owner: Owner,
	ids: string[],
	opened: OpenedChests
): Promise<void> {
	for (const id of ids) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: each chest is its own transaction, opened in order
			opened.results.push(await openChest(owner, id));
		} catch (error) {
			if (!(error instanceof InventoryError)) {
				throw error;
			}
			opened.errors.push({ code: error.code, id, message: error.message });
		}
	}
}

/* ------------------------------ trading cards ----------------------------- */

export type CardSeriesDef = (typeof CARD_SERIES)[number];

/** The set `seriesId`, or SERIES_NOT_FOUND. */
export function cardSeries(seriesId: number): CardSeriesDef {
	const series = CARD_SERIES.find((s) => s.id === seriesId);
	if (!series) {
		throw new InventoryError(
			404,
			"SERIES_NOT_FOUND",
			"This set does not exist."
		);
	}
	return series;
}

/** Every card of a set (catalog rows), or SERIES_NOT_FOUND. */
export async function seriesCards(
	series: CardSeriesDef,
	session: ClientSession
): Promise<StoreItemDoc[]> {
	const cards = await StoreItemModel.find(legacyIdFilter(series.set), null, {
		session,
	})
		.sort({ legacyId: 1 })
		.lean<StoreItemDoc[]>();
	if (cards.length === 0) {
		throw new InventoryError(
			404,
			"SERIES_NOT_FOUND",
			"This set does not exist."
		);
	}
	return cards;
}

/**
 * Use up one copy of every card (unfavourited duplicates first, legacy
 * DELETE ... LIMIT 1), or INCOMPLETE_SET. Returns the hold of what is made
 * from them (#483).
 */
export async function consumeSet(
	owner: Owner,
	cards: readonly Pick<StoreItemDoc, "_id">[],
	session: ClientSession
): Promise<Date | undefined> {
	const used: HoldCopy[] = [];
	for (const card of cards) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential writes on one transaction session
		const removed = await endCopy(
			// Never a wrapped present (#1351).
			{ itemId: card._id, userId: owner.userId, ...NOT_WRAPPED },
			{ event: "used", via: "craft" },
			session,
			sortSpec(["favourite", 1], ["shiny", 1], ["_id", 1])
		);
		if (!removed) {
			throw new InventoryError(
				400,
				"INCOMPLETE_SET",
				"You do not have every card of this set."
			);
		}
		used.push(removed);
	}
	return latestHold(used);
}

/** A finished set is a moment for the feed (#1739); its best card shows it. */
export async function shareSet(
	owner: Owner,
	series: CardSeriesDef,
	cards: readonly StoreItemDoc[],
	session: ClientSession
): Promise<void> {
	const [best] = cards.toSorted(
		(a, b) => qualityRankOf(b.quality) - qualityRankOf(a.quality)
	);
	await shareCardSet(owner.userId, series, best && String(best._id), {
		session,
	});
}

/** craft_set.php: consume one of each card of the series → its supply crate. */
export async function craftSet(
	owner: Owner,
	seriesId: number
): Promise<CraftReward[]> {
	const series = cardSeries(seriesId);
	return await withTransaction(async (session) => {
		const cards = await seriesCards(series, session);
		const before = await craftedBefore(owner, series.id, session);
		const heldUntil = await consumeSet(owner, cards, session);
		await pruneLoadout(owner.userId, {
			itemIds: cards.map((card) => card._id),
			session,
		});
		await shareSet(owner, series, cards, session);
		return await openSupplyCrate(owner, cards.length, session, {
			heldUntil,
			noResale: before > 0,
		});
	});
}

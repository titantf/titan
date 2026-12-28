// Pet Eggs in the plain rarity chests (#3609): which chests can give one, how
// often, and which egg. The opening (./chests.ts) and every page with odds ask
// here, so they cannot disagree. A chest made before the eggs came keeps the
// odds it was given with: its age is the "created" entry of its item history,
// which a trade, a listing or a gift never changes.
import type { ChestEggOdds } from "@hype/contracts/chest-contents";
import {
	CHEST_EGG_PCT,
	CHEST_EGG_WEIGHTS,
	CHEST_EGGS_FROM,
} from "@hype/contracts/pets/chest-eggs";
import {
	PET_EGG_KEYS,
	type PetEggKey,
	petEggFunction,
	petEggOf,
} from "@hype/contracts/pets/eggs";
import type { RandomWeaponChest } from "@hype/contracts/random-weapons";
import { ItemHistoryModel, StoreItemModel } from "@hype/db";
import { pickWeighted } from "@hype/db/lib/fair";

import { toItemDefView } from "./catalog";
import type { ClientSession, StoreItemDoc } from "./items";

interface Rule {
	chancePct: number;
	/** Chests made before this give no egg. */
	from: Date;
}

const LIVE: Rule = { chancePct: CHEST_EGG_PCT, from: CHEST_EGGS_FROM };

let rule: Rule | null = LIVE;

/**
 * Test-only: the preload (src/test-setup.ts) turns the eggs off, so a chest in
 * a suite about something else always gives an item of its own pool. Production
 * never calls this.
 */
export function setChestEggsForTests(next: Partial<Rule> | null): void {
	rule = next && { ...LIVE, ...next };
}

interface Chest {
	function?: string | null;
	quality?: string | null;
}

/** The eggs of one chest: the chance of any, and the weight of each. */
export interface ChestEggs {
	chancePct: number;
	weights: Readonly<Record<PetEggKey, number>>;
}

/** The eggs a chest made at `madeAt` can give; null when it gives none. */
export function chestEggs(chest: Chest, madeAt: Date): ChestEggs | null {
	const quality = chest.quality ?? "Common";
	const plain =
		chest.function === "Chest" && Object.hasOwn(CHEST_EGG_WEIGHTS, quality);
	if (!(rule && plain && madeAt >= rule.from)) {
		return null;
	}
	return {
		chancePct: rule.chancePct,
		weights: CHEST_EGG_WEIGHTS[quality as RandomWeaponChest],
	};
}

/** The eggs this one copy of `chest` can give, by the day it was made. */
export async function copyEggs(
	chest: Chest,
	{ serial }: { serial?: number | null },
	session: ClientSession
): Promise<ChestEggs | null> {
	if (!(serial && chestEggs(chest, new Date()))) {
		return null;
	}
	const made = await ItemHistoryModel.findOne(
		{ event: "created", seq: 0, serial },
		{ at: 1 },
		{ session }
	).lean<{ at: Date }>();
	return made && chestEggs(chest, made.at);
}

/** One egg of `eggs` as its item; null when the catalogue does not have it. */
export async function pickEgg(
	{ weights }: ChestEggs,
	session: ClientSession
): Promise<StoreItemDoc | null> {
	const key = pickWeighted(PET_EGG_KEYS, (egg) => weights[egg]);
	return await StoreItemModel.findOne(
		{ function: petEggFunction(key), retiredAt: null },
		null,
		{ session }
	).lean<StoreItemDoc>();
}

/**
 * Each egg of `eggs` that is in `items`, with its own chance in percent, the
 * plainest first. One that is not there gives a normal item instead, so its
 * chance stays with the pools.
 */
export function eggChances<
	T extends { function?: string | null; retiredAt?: Date | null },
>(
	eggs: ChestEggs | null,
	items: readonly T[]
): { chancePct: number; item: T }[] {
	if (!eggs) {
		return [];
	}
	return PET_EGG_KEYS.flatMap((key) => {
		const item = items.find(
			(one) => !one.retiredAt && petEggOf(one.function) === key
		);
		const chancePct = (eggs.chancePct * eggs.weights[key]) / 1000;
		return item && chancePct > 0 ? [{ chancePct, item }] : [];
	});
}

export const sumChances = (rows: readonly { chancePct: number }[]): number =>
	rows.reduce((sum, { chancePct }) => sum + chancePct, 0);

/** What the odds page of a chest made today tells about its eggs. */
export async function chestEggOdds(chest: Chest): Promise<ChestEggOdds | null> {
	const eggs = chestEggs(chest, new Date());
	if (!(eggs && rule)) {
		return null;
	}
	const since = rule.from.toISOString();
	const items = await StoreItemModel.find({
		function: { $in: PET_EGG_KEYS.map(petEggFunction) },
		retiredAt: null,
	}).lean<StoreItemDoc[]>();
	const found = eggChances(eggs, items);
	return found.length > 0
		? {
				chancePct: sumChances(found),
				eggs: found.map(({ chancePct, item }) => ({
					chancePct,
					item: toItemDefView(item),
				})),
				since,
			}
		: null;
}

const DAY = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});
const SHORT_DAY = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
});

/** The first day of the chests with eggs: "29 Dec 2026", in a game menu "29 Dec". */
export const chestEggDay = (inMenu = false): string =>
	(inMenu ? SHORT_DAY : DAY).format(rule?.from ?? CHEST_EGGS_FROM);

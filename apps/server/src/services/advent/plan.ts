// The default advent calendar: what each of the 25 doors holds.
//
// Only things that exist today are used. Credits, gems and lucky coins are
// currencies. Items are named by their legacy id and looked up in the store
// catalogue when the calendar is created; an item the catalogue does not have
// turns into its `orCents` credits instead, so a door is never empty and no
// item is invented.
//
//   2330 Stuffed Stocking, 2331 Festive Gift: the two festive items of the
//        Festive Mystery Bundle (services/inventory/catalog.ts MYSTERY_BUNDLE)
//   2515 Uncommon, 2516 Rare, 2517 Epic, 2518 Legendary: the level-up chests
//        (services/game/economy/levelup.ts CHEST_ITEM_IDS)
//
// There is no "Christmas crate" item in the catalogue, so door 25 holds the
// best chest that exists: the Legendary chest, and one month of Titan Plus.
//
// Shape of the month: small credits on most days, gems or lucky coins twice a
// week, something better on Sundays (6, 13, 20 December 2026), on St Nicholas
// (6), on 12, 18 and 24, and the best on 25.
//
// Per player who opens every door, with every item in the catalogue:
//   315.00 credits (31 500 cents), 110 gems, 80 lucky coins,
//   1 Stuffed Stocking, 1 Festive Gift, 1 Uncommon chest, 2 Rare chests,
//   2 Epic chests, 1 Legendary chest, 1 month of Titan Plus.
// If every item were missing the doors would pay 560.00 credits instead
// (the test suite pins both totals).
import { type mongoose, StoreItemModel } from "@hype/db";

import type { ItemRef, PartLike } from "./rules";

type PlanPart =
	| { amount: number; kind: "credits" | "gems" | "luckycoins" | "plus" }
	| { kind: "item"; legacyId: number; orCents: number; quantity: number };

interface PlanDoor {
	flavour: string;
	parts: PlanPart[];
}

/** Whole credits → cents. */
const credits = (whole: number): PlanPart => ({
	amount: whole * 100,
	kind: "credits",
});
const gems = (amount: number): PlanPart => ({ amount, kind: "gems" });
const lucky = (amount: number): PlanPart => ({ amount, kind: "luckycoins" });
/** Months of Titan Plus. */
const plus = (months: number): PlanPart => ({ amount: months, kind: "plus" });
const item = (legacyId: number, orCredits: number): PlanPart => ({
	kind: "item",
	legacyId,
	orCents: orCredits * 100,
	quantity: 1,
});

const STOCKING = 2330;
const FESTIVE_GIFT = 2331;
const UNCOMMON_CHEST = 2515;
const RARE_CHEST = 2516;
const EPIC_CHEST = 2517;
const LEGENDARY_CHEST = 2518;

const door = (flavour: string, ...parts: PlanPart[]): PlanDoor => ({
	flavour,
	parts,
});

/** Index 0 is door 1. */
export const ADVENT_DEFAULT_PLAN: readonly PlanDoor[] = [
	door("The first window lights up.", credits(10)),
	door("Somebody swept the step.", credits(10)),
	door("Left on the windowsill overnight.", gems(15)),
	door("Warm bread from the bakery.", credits(10)),
	door("A handful from the wishing well.", lucky(20)),
	door(
		"St Nicholas left something in your boot.",
		item(STOCKING, 15),
		credits(25)
	),
	door("The lamplighter tips his hat.", credits(10)),
	door("Frost flowers on the glass.", gems(15)),
	door("A coin under the doormat.", credits(10)),
	door("The well again. It likes you.", lucky(20)),
	door("Change from the shop counter.", credits(10)),
	door("Halfway. The shop left its light on.", item(RARE_CHEST, 30)),
	door("Sunday in the square.", item(UNCOMMON_CHEST, 15), credits(20)),
	door("Chimney smoke and a small tip.", credits(10)),
	door("Icicles that are not icicles.", gems(15)),
	door("The baker says thanks.", credits(10)),
	door("Tossed from a passing sleigh.", lucky(20)),
	door("One week to go.", item(EPIC_CHEST, 40)),
	door("Found in a coat pocket.", credits(10)),
	door("The last Sunday of Advent.", item(RARE_CHEST, 30), credits(20)),
	door("The longest night, the brightest window.", gems(15)),
	door("Carol singers pass the hat round.", credits(10)),
	door("Nearly there.", lucky(20)),
	door(
		"Christmas Eve. The whole street is lit.",
		item(EPIC_CHEST, 40),
		item(FESTIVE_GIFT, 15),
		credits(50)
	),
	door(
		"Merry Christmas from Titan.",
		item(LEGENDARY_CHEST, 60),
		credits(100),
		gems(50),
		plus(1)
	),
];

export interface ResolvedPlan {
	/** Legacy ids the catalogue does not have (their doors pay credits). */
	missingItems: number[];
	/** Reward and flavour per door, index 0 is door 1. */
	rewards: { flavour: string; reward: PartLike[] }[];
}

/** Add `cents` to the reward's credits part, or append one. */
function addCredits(reward: PartLike[], cents: number): void {
	const part = reward.find((p) => p.kind === "credits");
	if (part) {
		part.amount = (part.amount ?? 0) + cents;
	} else {
		reward.push({ amount: cents, kind: "credits" });
	}
}

/**
 * Turn a plan into stored rewards with `have` (legacy id → StoreItem id).
 * Pure: the tests use it to pin the totals.
 */
export function resolvePlan(
	plan: readonly PlanDoor[],
	have: ReadonlyMap<number, ItemRef>
): ResolvedPlan {
	const missing = new Set<number>();
	const rewards = plan.map(({ flavour, parts }) => {
		const reward: PartLike[] = [];
		let fallback = 0;
		for (const part of parts) {
			if (part.kind !== "item") {
				reward.push({ amount: part.amount, kind: part.kind });
				continue;
			}
			const itemId = have.get(part.legacyId);
			if (itemId === undefined) {
				missing.add(part.legacyId);
				fallback += part.orCents;
			} else {
				reward.push({ itemId, kind: "item", quantity: part.quantity });
			}
		}
		if (fallback > 0) {
			addCredits(reward, fallback);
		}
		return { flavour, reward };
	});
	return { missingItems: [...missing].sort((a, b) => a - b), rewards };
}

/** The default plan resolved against the store catalogue of this database. */
export async function resolveDefaultPlan(): Promise<ResolvedPlan> {
	const legacyIds = [
		...new Set(
			ADVENT_DEFAULT_PLAN.flatMap((d) =>
				d.parts.flatMap((p) => (p.kind === "item" ? [p.legacyId] : []))
			)
		),
	];
	const rows = await StoreItemModel.find(
		{ legacyId: { $in: legacyIds } },
		{ legacyId: 1 }
	).lean<{ _id: mongoose.Types.ObjectId; legacyId?: number }[]>();
	const have = new Map<number, ItemRef>();
	for (const row of rows) {
		if (typeof row.legacyId === "number") {
			have.set(row.legacyId, row._id);
		}
	}
	return resolvePlan(ADVENT_DEFAULT_PLAN, have);
}

/** Sum of each currency over a list of rewards (the notes and tests quote it). */
export function planTotals(rewards: readonly PartLike[][]): {
	credits: number;
	gems: number;
	items: number;
	luckycoins: number;
	plusMonths: number;
} {
	const totals = {
		credits: 0,
		gems: 0,
		items: 0,
		luckycoins: 0,
		plusMonths: 0,
	};
	for (const part of rewards.flat()) {
		if (part.kind === "item") {
			totals.items += part.quantity ?? 0;
		} else if (part.kind === "plus") {
			totals.plusMonths += part.amount ?? 0;
		} else if (
			part.kind === "credits" ||
			part.kind === "gems" ||
			part.kind === "luckycoins"
		) {
			totals[part.kind] += part.amount ?? 0;
		}
	}
	return totals;
}

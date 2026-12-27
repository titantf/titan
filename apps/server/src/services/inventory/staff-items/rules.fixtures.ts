// Shared fixtures of the staff item rule suites (rules.test.ts,
// function-formats.test.ts): a base item, one valid change per field and a
// checkEdit runner that reports the error code.
import {
	diffStaffItem,
	STAFF_ITEM_DEFAULTS,
	type StaffItemFieldKey,
	type StaffItemValues,
} from "@hype/contracts/staff-item-registry";

import { checkEdit, type EditFlags, StaffItemError } from "./rules";

export const BASE: StaffItemValues = {
	...STAFF_ITEM_DEFAULTS,
	name: "Test Item",
	price: 1000,
};

/** A different, valid value for each field. */
export const OTHER: StaffItemValues = {
	currency: "gems",
	currencyPrice: 500,
	description: "New text",
	failChance: 25,
	featured: true,
	function: "Item_Refund",
	image: "images/items/new.png",
	isGiftable: false,
	isMarketable: false,
	isTradable: false,
	loadoutSlot: 6,
	maxLevel: 10,
	minLevel: 1,
	name: "Renamed",
	plusOnly: true,
	price: 2000,
	quality: "Rare",
	sale: 0.25,
	saleEndsAt: 1_893_456_000_000,
	saleStartsAt: 1_892_160_000_000,
	shopLimit: 25,
	type: "Passive",
	typeCustom: "Relic",
};

/** One valid change of `field` alone, and the item it is made on. */
export function singleChange(field: StaffItemFieldKey): {
	before: StaffItemValues;
	set: Partial<StaffItemValues>;
} {
	const set = { [field]: OTHER[field] } as Partial<StaffItemValues>;
	if (field === "currency") {
		// Gems go without a price in credits.
		return { before: { ...BASE, price: 0 }, set };
	}
	if (field === "currencyPrice") {
		return { before: { ...BASE, currency: "gems", price: 0 }, set };
	}
	if (field === "failChance") {
		// Only a consumable that is an effect in game can fail.
		return {
			before: { ...BASE, function: "Item_Nuke", type: "Consumable" },
			set,
		};
	}
	if (field === "loadoutSlot") {
		// Slot 6 takes battle calls only.
		return { before: { ...BASE, type: "Battle Call" }, set };
	}
	if (field === "minLevel") {
		return { before: { ...BASE, maxLevel: 10 }, set };
	}
	return { before: BASE, set };
}

interface Attempt {
	before?: StaffItemValues;
	creating?: boolean;
	flags?: EditFlags;
	isRoot?: boolean;
	owned?: { copies: number; players: number };
	set: Partial<StaffItemValues>;
}

export function attempt({
	before = BASE,
	creating = false,
	flags = { reason: "testing the rules" },
	isRoot = true,
	owned = { copies: 0, players: 0 },
	set,
}: Attempt) {
	return checkEdit({
		after: { ...before, ...set },
		before,
		changes: diffStaffItem(before, set),
		creating,
		flags,
		isRoot,
		owned,
	});
}

export function codeOf(run: () => unknown): string {
	try {
		run();
	} catch (error) {
		if (error instanceof StaffItemError) {
			return `${error.status} ${error.code}`;
		}
		throw error;
	}
	return "ok";
}

export const ALL_CONFIRMED: EditFlags = {
	confirmFree: true,
	confirmOwned: true,
	reason: "testing the rules",
};

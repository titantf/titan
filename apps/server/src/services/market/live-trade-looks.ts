// What the players see of an item on the table of a live trade (#535), as one
// short text. The owner can still change an item that lies there: take its
// paint off, move its kills, wrap it. The row and the owner stay the same, so
// the table remembers how each item looked and compares.
import { createHash } from "node:crypto";
import { InventoryItemModel, ITEM_COPY_FIELDS } from "@hype/db";

import type { Session } from "./common";
import { type AgreedRead, agreedOn, farMoreWorn } from "./trade-agreed";

/** By inventory id. */
export type Looks = Record<string, string>;

/** Not seen at the table, and they change by themselves. */
const UNSEEN: ReadonlySet<string> = new Set([
	"legacyId",
	"levelXp",
	"paidPrice",
	"serial",
]);
const FIELDS = [
	"itemId",
	...ITEM_COPY_FIELDS.filter((field) => !UNSEEN.has(field)),
];
/** The stored fields `lookOf` reads, as a query's projection. */
export const LOOK_FIELDS = Object.fromEntries(
	FIELDS.map((field) => [field, 1])
);

/**
 * What changes by itself while its owner plays with the item on: Ready would
 * never hold. A worn pet (#1608) gets one XP and a little hungrier every
 * minute; its name, litters and rest are changes. The kills of a Strange copy
 * and the wear of a kept weapon stand next to the look (`lookOf`), because
 * there a loss can be a change (#4747).
 */
const PLAYED: Partial<Record<string, readonly string[]>> = {
	pet: ["food", "xp"],
	strange: ["kills"],
	weapon: ["durability"],
};

/** A field as it counts for the look. */
function lookPart(field: string, value: unknown): unknown {
	const played = PLAYED[field];
	if (!(played && value)) {
		return value ?? null;
	}
	return Object.fromEntries(
		Object.entries(value).filter(([key]) => !played.includes(key))
	);
}

/**
 * The look of a copy read with (at least) `LOOK_FIELDS`: "<hash>.<kills>.<wear
 * in percent>". Two looks are compared with `remembered`.
 */
export function lookOf(copy: Record<string, unknown>): string {
	const hash = createHash("sha256")
		.update(JSON.stringify(FIELDS.map((field) => lookPart(field, copy[field]))))
		.digest("base64url")
		.slice(0, 22);
	const { kills, wearPercent } = agreedOn(copy as AgreedRead);
	return `${hash}.${kills ?? 0}.${wearPercent ?? 0}`;
}

const partsOf = (look: string) => {
	const [hash, kills = 0, wear = 0] = look.split(".");
	return { hash, kills: Number(kills), wear: Number(wear) };
};

/**
 * What the table remembers of an item that looked like `then` and looks like
 * `now`, or null when its owner changed it. As in a trade offer
 * (./trade-agreed.ts) new kills and a little wear are no change; kills moved
 * away and a far more worn weapon are. The best of both is remembered: kills
 * the other player saw cannot leave again unseen, and little wear adds up.
 */
export function remembered(then = "", now = ""): string | null {
	if (then === now) {
		return now;
	}
	const [old, seen] = [partsOf(then), partsOf(now)];
	if (
		old.hash !== seen.hash ||
		seen.kills < old.kills ||
		farMoreWorn(old.wear, seen.wear)
	) {
		return null;
	}
	return `${seen.hash}.${seen.kills}.${Math.max(old.wear, seen.wear)}`;
}

/** How these items look now. An item that does not exist is absent. */
export async function loadLooks(
	ids: readonly string[],
	session?: Session
): Promise<Looks> {
	if (ids.length === 0) {
		return {};
	}
	const copies = await InventoryItemModel.find(
		{ _id: { $in: ids } },
		LOOK_FIELDS,
		{ session }
	).lean<Record<string, unknown>[]>();
	return Object.fromEntries(
		copies.map((copy) => [String(copy._id), lookOf(copy)])
	);
}

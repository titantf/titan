// What the players see of an item on the table of a live trade (#535), as one
// short text. The owner can still change an item that lies there: take its
// paint off, move its kills, wrap it. The row and the owner stay the same, so
// the table remembers how each item looked and compares.
import { createHash } from "node:crypto";
import { InventoryItemModel, ITEM_COPY_FIELDS } from "@hype/db";

import type { Session } from "./common";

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
 * A field as it counts for the look. A worn pet (#1608) gets one XP and a
 * little hungrier every minute its owner plays, so its XP and its food are not
 * changes: Ready would never hold. Its name, litters and rest are changes.
 */
function lookPart(field: string, value: unknown): unknown {
	if (field !== "pet" || !value) {
		return value ?? null;
	}
	const { food: _food, xp: _xp, ...pet } = value as Record<string, unknown>;
	return pet;
}

/** The look of a copy read with (at least) `LOOK_FIELDS`. */
export const lookOf = (copy: Record<string, unknown>): string =>
	createHash("sha256")
		.update(JSON.stringify(FIELDS.map((field) => lookPart(field, copy[field]))))
		.digest("base64url")
		.slice(0, 22);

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

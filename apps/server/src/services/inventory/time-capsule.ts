// The Time Capsule (titantf/titan#935): a chest that is sealed for 7 days from the
// moment a player gets it. Then it opens like a Rare chest that rolls twice, and
// both items are kept (./chests.ts). The time is on the copy (`opensAt`) and goes
// with it when it changes hands, so a trade neither starts it again nor skips it.
// Nothing is rolled before it opens: a waiting capsule has no contents to look up.
import { TIME_CAPSULE_FUNCTION } from "@hype/contracts/time-capsule";
import type { mongoose } from "@hype/db";

import { InventoryError } from "./errors";

export { TIME_CAPSULE_FUNCTION } from "@hype/contracts/time-capsule";
export const TIME_CAPSULE_ID = 5067;

const DAY_MS = 86_400_000;
export const CAPSULE_DAYS = 7;

interface CapsuleRow {
	_id: mongoose.Types.ObjectId;
	opensAt?: Date | null;
}

/** The chests that draw from their own rarity, or by chance from the next one. */
export const rollsRarity = (fn: string | null | undefined): boolean =>
	fn === "Chest" || fn === TIME_CAPSULE_FUNCTION;

/** What a new copy is stored with: when it opens. Nothing for any other item. */
export const capsuleMark = (
	fn: string | null | undefined,
	at: Date
): { opensAt?: Date } =>
	fn === TIME_CAPSULE_FUNCTION
		? { opensAt: new Date(at.getTime() + CAPSULE_DAYS * DAY_MS) }
		: {};

/** When this copy can be opened, null for any other item. */
export function capsuleOpensAt(
	fn: string | null | undefined,
	row: CapsuleRow
): Date | null {
	if (fn !== TIME_CAPSULE_FUNCTION) {
		return null;
	}
	// A copy without the time counts from when it was made, never as open.
	return row.opensAt ?? capsuleMark(fn, row._id.getTimestamp()).opensAt ?? null;
}

/** True while the copy is a Time Capsule that cannot be opened yet. */
export function isSealed(
	fn: string | null | undefined,
	row: CapsuleRow,
	now = new Date()
): boolean {
	const at = capsuleOpensAt(fn, row);
	return at !== null && at.getTime() > now.getTime();
}

/** Refuses to open a Time Capsule before its time. It is not used up. */
export function assertCapsuleReady(
	fn: string | null | undefined,
	row: CapsuleRow
): void {
	const at = capsuleOpensAt(fn, row);
	if (at && isSealed(fn, row)) {
		const when = at.toISOString().slice(0, 16).replace("T", " ");
		throw new InventoryError(
			400,
			"CAPSULE_SEALED",
			`This Time Capsule is sealed until ${when} UTC. It was not used.`
		);
	}
}

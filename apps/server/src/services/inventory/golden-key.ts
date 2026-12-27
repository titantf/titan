// Golden Key (#1050): using one leaves a key waiting on the profile; the next
// chest the player opens takes it in its own transaction, rolls twice and
// keeps the better item (chests.ts `openChest`). One key can wait at a time.
import { ProfileModel } from "@hype/db";

import { InventoryError } from "./errors";
import type { ClientSession, Id } from "./items";

export const GOLDEN_KEY_FUNCTION = "Item_GoldenKey";

export const GOLDEN_KEY_ARMED_MESSAGE =
	"You already have a Golden Key waiting for your next chest. The item was not consumed.";

export const GOLDEN_KEY_READY_MESSAGE =
	"Golden Key ready: your next chest rolls twice and you keep the better item.";

/** Leaves a key waiting. False when one already waits (refuse, spend nothing). */
export async function armGoldenKey(
	userId: Id,
	session: ClientSession
): Promise<boolean> {
	const res = await ProfileModel.updateOne(
		{ goldenKeyAt: { $exists: false }, userId },
		{ $set: { goldenKeyAt: new Date() } },
		{ session }
	);
	return res.modifiedCount === 1;
}

/** A chest that opens by itself (#2281) leaves a waiting key to the player. */
export async function assertNoGoldenKey(
	owner: { userId: Id },
	session: ClientSession
): Promise<void> {
	const waits = await ProfileModel.exists({
		goldenKeyAt: { $exists: true },
		userId: owner.userId,
	}).session(session);
	if (waits) {
		throw new InventoryError(
			409,
			"GOLDEN_KEY_WAITING",
			"Your Golden Key waits for a chest you open yourself."
		);
	}
}

/** Takes the waiting key, if any, for the chest being opened. */
export async function takeGoldenKey(
	owner: { userId: Id },
	session: ClientSession
): Promise<boolean> {
	const res = await ProfileModel.updateOne(
		{ goldenKeyAt: { $exists: true }, userId: owner.userId },
		{ $unset: { goldenKeyAt: 1 } },
		{ session }
	);
	return res.modifiedCount === 1;
}

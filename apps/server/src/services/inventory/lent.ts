// Weapons that are out on a game server (#7016): their owner dropped one in
// game, and it lies on the ground or a teammate borrows it. It stays the
// owner's the whole time, so until it is back it cannot be sold, traded,
// gifted, used up or deleted. `weapon.lentUntil` says so: a lease of a few
// minutes the game server renews while the weapon is out and ends when it is
// back (`items.weapon.lend`), so a server that stops never locks one for good.
// The item gateway sets it (./item-gateway-wear.ts). Every move to another
// player asks for it in `assertCopiesMayLeave` (../market/item-hold.ts).
import { InventoryItemModel, type mongoose } from "@hype/db";

import { InventoryError } from "./errors";

type Id = string | mongoose.Types.ObjectId;

/** How long one report of the game server counts; it reports every 4 minutes. */
export const LEND_LEASE_MS = 10 * 60_000;

/** Error code of every refusal of a weapon that is out on a server. */
export const ITEM_LENT = "ITEM_LENT";

export const LENT_MESSAGE =
	"You dropped this weapon on a server, and it is still out there. It comes back to you at your next spawn, or when you leave the server.";

/** What anyone but the owner is told. */
export const LENT_BY_OWNER =
	"This weapon is in use on a server. Try again in a few minutes.";

/** Filter part: only copies that are not out on a server. */
export const notLent = (now = new Date()) => ({
	"weapon.lentUntil": { $not: { $gt: now } },
});

/** True when one of these inventory copies is out on a server. */
export async function anyLent(
	ids: readonly Id[],
	session?: mongoose.ClientSession | null,
	now = new Date()
): Promise<boolean> {
	const lent = await InventoryItemModel.exists({
		_id: { $in: ids },
		"weapon.lentUntil": { $gt: now },
	}).session(session ?? null);
	return lent !== null;
}

/** Throw ITEM_LENT (409) when this copy is out on a server. */
export async function refuseIfLent(
	id: Id,
	session?: mongoose.ClientSession | null
): Promise<void> {
	if (await anyLent([id], session)) {
		throw new InventoryError(409, ITEM_LENT, LENT_MESSAGE);
	}
}

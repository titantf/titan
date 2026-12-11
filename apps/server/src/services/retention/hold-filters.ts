// Query filters that leave out the rows of held players (./holds). Rules
// query the driver directly, which does not cast, so user ids become
// ObjectIds here.
import { mongoose } from "@hype/db";

import type { Holds } from "./holds";
import type { Filter } from "./rule";

/** Held user ids as ObjectIds. */
export const heldUserIds = (holds: Holds): mongoose.Types.ObjectId[] =>
	[...holds.userIds]
		.filter((id) => mongoose.isValidObjectId(id))
		.map((id) => new mongoose.Types.ObjectId(id));

/**
 * Rows of no held player: `steamId` names the SteamID64 field (if the
 * collection has one), `users` every field holding a user id. A row with the
 * field unset is not held by it.
 */
export function notHeldPlayer(
	holds: Holds,
	fields: { steamId?: string; users: readonly string[] }
): Filter {
	const users = heldUserIds(holds);
	const filter: Filter = {};
	if (fields.steamId) {
		filter[fields.steamId] = { $nin: [...holds.steamIds] };
	}
	for (const field of fields.users) {
		filter[field] = { $nin: users };
	}
	return filter;
}

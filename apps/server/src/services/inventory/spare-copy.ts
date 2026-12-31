// Which copy is used up when the player did not pick one: a card of a set
// craft, a consumable in game.
import { endUnit } from "./item-gateway-unit";
import type { ItemEnd } from "./item-history";
import type { ClientSession, Id } from "./items";
import { sortSpec } from "./sort";
import { NOT_WRAPPED } from "./wrapped";

/**
 * Uses up one copy of an item, or null without one: a plain copy that is not in
 * `traded` (./auto-slot-rules.ts `tradedCopies`) when there is one, so the use
 * does not break a trade. Then the others, a plain one before a Shiny one,
 * favourites last. Never a wrapped present (#1351). An old stack loses one
 * unit (#5051).
 */
export async function endSpareCopy(
	userId: Id,
	itemId: Id,
	traded: ReadonlySet<string>,
	end: ItemEnd,
	session: ClientSession
) {
	const mine = { itemId, userId, ...NOT_WRAPPED };
	const spare = {
		...mine,
		_id: { $nin: [...traded] },
		favourite: { $ne: true },
		shiny: { $ne: true },
	};
	const plainFirst = sortSpec(["shiny", 1], ["_id", 1]);
	return (
		(await endUnit(spare, end, session, sortSpec(["_id", 1]))) ??
		(await endUnit(
			{ ...mine, favourite: { $ne: true } },
			end,
			session,
			plainFirst
		)) ??
		(await endUnit(mine, end, session, plainFirst))
	);
}

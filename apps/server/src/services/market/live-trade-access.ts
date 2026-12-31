// Who may sit at which live trade (#535). With the flag `liveTrades` on it is
// everybody. While it is off only the two test accounts may, with each other
// (../core/test-accounts.ts); their tables are marked `test`, and so is the
// trade at the end, which counts for no reputation and no public history.
import { LiveTradeModel } from "@hype/db";

import { isFlagEnabled } from "../core/flags";
import { testersFor } from "../core/test-accounts";
import { type Id, MarketError, type ObjectId, toObjectId } from "./common";

export interface LiveTradeAccess {
	/** The flag is on. */
	open: boolean;
	/** While it is off: the two test accounts, when the viewer is one of them. */
	testers: readonly string[];
}

export const OPEN_TO_ALL: LiveTradeAccess = { open: true, testers: [] };

export async function liveTradeAccess(viewerId: Id): Promise<LiveTradeAccess> {
	return (await isFlagEnabled("liveTrades"))
		? OPEN_TO_ALL
		: { open: false, testers: testersFor(viewerId) };
}

interface TableFilter {
	$and?: { bluId: { $in: ObjectId[] }; redId: { $in: ObjectId[] } }[];
	test?: boolean;
}

/** The part of a query that leaves only the tables of `access`. */
export function tableFilter({ open, testers }: LiveTradeAccess): TableFilter {
	if (open) {
		return {};
	}
	const pair = { $in: testers.map(toObjectId) };
	return { $and: [{ bluId: pair, redId: pair }], test: true };
}

/** Whether `access` lets the viewer trade with this player. */
export const partnerAllowed = (
	{ open, testers }: LiveTradeAccess,
	partnerId: Id
): boolean => open || testers.includes(String(partnerId));

/** What a new table of these two is; null when they may not have one. */
export function tableKind(
	access: LiveTradeAccess,
	redId: Id,
	bluId: Id
): "open" | "test" | null {
	if (access.open) {
		return "open";
	}
	return partnerAllowed(access, redId) && partnerAllowed(access, bluId)
		? "test"
		: null;
}

/** Throws the 404 of an unknown table for one this viewer may not reach. */
export async function assertTableOpen(id: Id, viewerId: Id): Promise<void> {
	const access = await liveTradeAccess(viewerId);
	if (access.open) {
		return;
	}
	const reachable = await LiveTradeModel.exists({
		...tableFilter(access),
		_id: toObjectId(id),
	});
	if (!reachable) {
		throw new MarketError(
			404,
			"NOT_FOUND",
			"This trade does not exist, or you are not part of it."
		);
	}
}

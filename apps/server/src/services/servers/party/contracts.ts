// Who is in a party decides whether the game counts for the party's contracts
// (titantf/titan#4037): each player who came or went is told once the change is
// saved. No watch on the collection: `seenAt` changes there every minute.
import { logGameError } from "../../game/core/log";
import { bulkBumpRevs, revFromDate } from "../../game/core/revs";
import type { PartyRow } from "./rules";

/** SteamID64 of who came or went, by the transaction that saves it. */
const moves = new WeakMap<object, Set<string>>();

/** Starts one attempt of a transaction: a retry forgets the one before. */
export function followMoves(session: object): ReadonlySet<string> {
	const moved = new Set<string>();
	moves.set(session, moved);
	return moved;
}

const steamIdsOf = (party: PartyRow | null) =>
	new Set(party?.members.map(({ steamId }) => steamId));

export function noteMoves(
	before: PartyRow | null,
	after: PartyRow | null,
	session: object
): void {
	const were = steamIdsOf(before);
	const are = steamIdsOf(after);
	for (const steamId of [...were, ...are]) {
		if (were.has(steamId) !== are.has(steamId)) {
			moves.get(session)?.add(steamId);
		}
	}
}

/** The game reads the group contracts of these players again. Never fails the change. */
export async function tellContracts(
	steamIds: ReadonlySet<string>
): Promise<void> {
	const rev = revFromDate(new Date());
	try {
		await bulkBumpRevs(
			new Map(
				[...steamIds].map((steamId) => [
					steamId,
					new Map([["groupQuests", rev]]),
				])
			)
		);
	} catch (error) {
		logGameError("[game] party contracts of a changed party failed", error);
	}
}

import { SUPPORT_SENDER } from "../../lib/site";
import { loadUserCards } from "../core/user-cards";
import { ObjectId, type ObjectIdType } from "./mongo";

export interface PersonSummary {
	avatar: string;
	id: string;
	level: number;
	name: string;
	nameColor: string;
	/** Rebirths so far; no name shows them (#1916). Absent without one. */
	rebirths?: number;
	role: string;
	steamId: string | null;
}

const UNKNOWN: Omit<PersonSummary, "id"> = {
	avatar: "",
	level: 1,
	name: "Unknown",
	nameColor: "",
	role: "user",
	steamId: null,
};

/**
 * The author id of the replies the site posts itself (the closing note on a
 * ticket with no reply for 12 months). An id of its own, used for nothing
 * else: time zero, which the driver never gives a document, then the bytes
 * of "hypesupp". Not the all-zero id: the legacy import writes that one as a
 * placeholder for references it has not resolved yet, and the game code uses
 * it for the site. No user has this id.
 */
export const SITE_AUTHOR_ID: ObjectIdType = new ObjectId(
	"000000006879706573757070"
);

/**
 * How a reply the site posted itself shows: as the site's support sender.
 * Only a ticket thread decides that, per reply (./tickets.ts
 * getTicketThread); `personOrUnknown` knows nothing of it, so the id shows
 * as unknown everywhere else.
 */
export const SITE_AUTHOR: PersonSummary = {
	...UNKNOWN,
	id: String(SITE_AUTHOR_ID),
	name: SUPPORT_SENDER,
};

/**
 * Display info (name, avatar, level, role) for a set of user ids. The role is
 * the real one, for staff tools; `forPublic` hides that of undercover staff
 * (#1242), for an answer that every visitor can read.
 */
export async function loadPeople(
	ids: Iterable<ObjectIdType | string>,
	{ forPublic = false }: { forPublic?: boolean } = {}
): Promise<Map<string, PersonSummary>> {
	const unique = [...new Set([...ids].map(String))];
	const cards = await loadUserCards(unique);
	const out = new Map<string, PersonSummary>();
	for (const id of unique) {
		const card = cards.get(id);
		const hideRole = forPublic && card?.undercover;
		out.set(
			id,
			card
				? {
						avatar: card.avatar,
						id,
						level: card.level,
						name: card.name,
						nameColor: card.nameColor,
						rebirths: card.rebirths,
						role: hideRole ? "user" : (card.roleRaw ?? "user"),
						steamId: card.steamId || null,
					}
				: { ...UNKNOWN, id }
		);
	}
	return out;
}

export const personOrUnknown = (
	map: Map<string, PersonSummary>,
	id: ObjectIdType | string
): PersonSummary => map.get(String(id)) ?? { ...UNKNOWN, id: String(id) };

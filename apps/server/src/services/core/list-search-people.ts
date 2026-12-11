// List search over rows that point at players (LFG leader, couple partners,
// trade partner, ticket author, …). A row stores a SteamID or user id, the
// name lives on the profile, and a regex over every profile would scan the
// whole collection. So the caller hands over the players of the rows it may
// show (already bounded by its own filter); their names are loaded by id
// (index lookups) and matched here. The ids found per word go into the
// `people` of `rowWordsFilter` (list-search.ts).
import { mongoose } from "@hype/db";

import { hasAllWords } from "./list-search";
import { loadUserCards } from "./user-cards";

/** How the row points at a player: by SteamID64 or by user id. */
export type PersonKey = "steamId" | "userId";

/**
 * For each word, the given players whose display name or SteamID holds it
 * (empty lists for no words). User ids come back as ObjectIds, ready for `$in`.
 */
export async function peopleByWord(
	words: readonly string[],
	ids: Iterable<string | mongoose.Types.ObjectId | null | undefined>,
	by: PersonKey
): Promise<unknown[][]> {
	if (words.length === 0) {
		return [];
	}
	const cards = await loadUserCards(ids, { by });
	const people = [...cards].map(([id, card]) => ({
		id: by === "userId" ? new mongoose.Types.ObjectId(id) : id,
		text: `${card.name} ${card.steamId}`,
	}));
	return words.map((word) =>
		people.filter((p) => hasAllWords(p.text, [word])).map((p) => p.id)
	);
}

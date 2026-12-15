import { plainText } from "@hype/contracts/colour-codes";
// Reward search on a battle pass track (pure, unit tested).
import {
	filterByWords,
	hasAllWords,
	searchWords,
} from "@hype/contracts/search-words";

import type { BattlepassLevel } from "./types";

/**
 * The levels a reward search keeps: a tier named by the words ("tier 10", or "level 10" as legacy said)
 * with all its rewards, else only the rewards whose quality and name hold
 * every word. All levels for no words.
 */
export function searchLevels(
	levels: BattlepassLevel[],
	query: string
): BattlepassLevel[] {
	const words = searchWords(query);
	if (words.length === 0) {
		return levels;
	}
	return levels
		.map((l) =>
			hasAllWords(`Tier ${l.level} Level ${l.level}`, words)
				? l
				: {
						...l,
						items: filterByWords(
							l.items,
							query,
							(i) => `${i.quality} ${plainText(i.name)}`
						),
					}
		)
		.filter((l) => l.items.length > 0);
}

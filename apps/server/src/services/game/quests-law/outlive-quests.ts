// "Outlive N opponents" quests. The game counts `outlive` only in modes where a
// dead player stays dead for the round (set `lastlife` of the mode files,
// titantf/titan#1491). Three imported quests cannot be done as stored: two name
// MvM and Machine Attacks, where players respawn, and one names no mode. Their
// rows stay as imported; the game and the site get them as they can be done.
import { gamemodeTracks } from "@hype/contracts/game-modes";
import { type LawFilter, LawFilterSchema } from "@hype/game-contract";

export const OUTLIVE = "outlive";
export const OUTLIVE_TEXT = "Outlive Opponents in modes without respawns";

/** The stored filter, or null when it cannot be read (left alone then). */
function read(raw: unknown): LawFilter | null {
	const parsed = LawFilterSchema.safeParse(raw ?? {});
	return parsed.success ? parsed.data : null;
}

const modesOf = (filter: LawFilter) => filter.gamemodes?.any ?? [];

const countsIn = (names: readonly string[]) =>
	names.some((name) => gamemodeTracks(name, OUTLIVE));

/** Does this quest name modes, none of which can count it? Never handed out. */
export function neverCounts(code: string, raw: unknown): boolean {
	const filter = code === OUTLIVE ? read(raw) : null;
	const names = filter ? modesOf(filter) : [];
	return names.length > 0 && !countsIn(names);
}

/**
 * A quest as the player can do it: an `outlive` quest without a mode that
 * counts it counts in every mode without respawns, and says so. The team limit
 * goes with the mode it was written for (RED is the players' team in MvM).
 */
export function doableQuest<
	T extends { description?: string | null; filter?: unknown },
>(code: string, quest: T): T {
	const filter = code === OUTLIVE ? read(quest.filter) : null;
	if (!filter || countsIn(modesOf(filter))) {
		return quest;
	}
	if (modesOf(filter).length === 0) {
		return { ...quest, description: OUTLIVE_TEXT };
	}
	const { gamemodes: _modes, self, ...rest } = filter;
	const { teams: _teams, ...player } = self ?? {};
	return {
		...quest,
		description: OUTLIVE_TEXT,
		filter: Object.keys(player).length > 0 ? { ...rest, self: player } : rest,
	};
}

// The level chips' model (pure, unit tested): one answer of GET
// /api/social/profiles/:steamId/levels as the chips to show, in a fixed order.
import type { PlayerLevelsResponse } from "@hype/contracts/player-levels";

import type { LevelKind } from "./level-badge";

/** One of a player's levels, as a chip shows it. */
export interface PlayerLevel {
	/** Collector levels: everything collected. */
	complete?: boolean;
	kind: LevelKind;
	level: number;
}

/** The chips for one answer of the levels read, in a fixed order. */
export function levelsFromResponse(res: PlayerLevelsResponse): PlayerLevel[] {
	return [
		{ kind: "career", level: res.career },
		res.season === null || res.season < 1
			? null
			: { kind: "season", level: res.season },
		res.battlepass === null ? null : { kind: "pass", level: res.battlepass },
		res.items
			? { complete: res.items.complete, kind: "items", level: res.items.level }
			: null,
		res.cards
			? { complete: res.cards.complete, kind: "cards", level: res.cards.level }
			: null,
	].filter((l): l is PlayerLevel => l !== null);
}

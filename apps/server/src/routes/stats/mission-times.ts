// The MvM mission times board (#1443). Mounted on /api/stats/leaderboards by
// ../stats.ts.
import type { MissionTimeRow } from "@hype/contracts/mission-times";
import type { PlayerRef } from "@hype/contracts/stats";
import { Hono } from "hono";

import { type AppEnv, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { missionTimesBoard } from "../../services/stats/mission-times";
import { missionTimesQuery, missionTimesResponse } from "./schemas";
import { publicCache, SCOPE_ERRORS, withNameTags } from "./shared";

/** Tag chips and marks, once per player card (a card is shared by its rows). */
function withTeamTags(rows: MissionTimeRow[]) {
	const cards = new Set<PlayerRef>(
		rows.flatMap((row) =>
			row.players.flatMap(({ player }) => (player ? [player] : []))
		)
	);
	return withNameTags([...cards].map((player) => ({ player })));
}

export const missionTimeRoutes = new Hono<AppEnv>()
	/** GET /missions?mission=ep2&x1000=1: the fastest teams on a Machine Attacks mission. */
	.get(
		"/missions",
		describe({
			description:
				"The best time of each team on one Machine Attacks mission, faster first, then the earlier run. The clock runs from the first wave to the end of the mission, breaks and retries included. Only ranked runs count: no cheats, skipped waves, staff help, extra cash or changed settings, and started at wave 1. x1000 is a difficulty of its own, with its own board. A player whose `wavesPlayed` is below the run's `waves` joined midway. `stars` and `creditGrade` are only on runs saved with them.",
			errors: SCOPE_ERRORS,
			response: missionTimesResponse,
			summary: "Fastest teams on an MvM mission (top 25)",
			tags: ["stats"],
		}),
		validate("query", missionTimesQuery),
		async (c) => {
			const { mission, x1000 } = c.req.valid("query");
			const body = await missionTimesBoard(
				{ mission, x1000: x1000 === undefined ? undefined : x1000 === "1" },
				withTeamTags
			);
			publicCache(c);
			return c.json(body);
		}
	);

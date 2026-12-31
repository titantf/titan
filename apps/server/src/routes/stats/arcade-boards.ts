// The leaderboard of each arcade game (#474). Mounted on
// /api/stats/leaderboards by ../stats.ts.
import type { ArcadeBoardGame } from "@hype/contracts/arcade-boards";
import type { PlayerRef } from "@hype/contracts/stats";
import { Hono } from "hono";

import { type AppEnv, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { arcadeGameBoard } from "../../services/stats/arcade-game-boards";
import { cached, STALE_MS } from "../../services/stats/cache";
import { arcadeBoardParam, arcadeBoardResponse } from "./arcade-schemas";
import { publicCache, SCOPE_ERRORS, withNameTags } from "./shared";

/** Worked out at most every 5 minutes, as the combined arcade board. */
const TTL_MS = 5 * 60_000;

const boardOf = (game: ArcadeBoardGame) =>
	cached(
		`lb:arcade:${game}`,
		TTL_MS,
		async () => {
			const board = await arcadeGameBoard(game);
			// Marks the player cards of the board in place.
			const rows: { player: PlayerRef }[] = board.items;
			await withNameTags(rows);
			return board;
		},
		STALE_MS
	);

export const arcadeBoardRoutes = new Hono<AppEnv>()
	/** GET /arcade/jackpot: the top players of one arcade game. */
	.get(
		"/arcade/:game",
		describe({
			description:
				"Everybody ranks, of all time: Titan Farm by crops collected, The Climb by best floor, Fort Fortune by stars, coinflips by finished flips won, and the Super Jackpot, the lottery and Break the Safe by rounds won. Only results the server worked out itself count. The players with the most arcade wins of all chance games together: /api/stats/leaderboards/casino.",
			errors: SCOPE_ERRORS,
			response: arcadeBoardResponse,
			summary: "Best players of one arcade game (top 100)",
			tags: ["stats"],
		}),
		validate("param", arcadeBoardParam),
		async (c) => {
			const body = await boardOf(c.req.valid("param").game);
			publicCache(c);
			return c.json(body);
		}
	);

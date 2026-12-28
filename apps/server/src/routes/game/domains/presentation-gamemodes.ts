// Game domain router: presentation-gamemodes — owned by the presentation-gamemodes domain (docs/game/ARCHITECTURE.md
// §15.2). Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /dodgeball/records                         season 2 world record speed + top SR (legacy T_TopSpeed)
//   GET /dodgeball/leaderboard?metric&season&page  top players, 6 per page (legacy dodgeball/top.sp)
//   GET /legends                                   the legends awake now (Defeat the 7 Legends; titan-legends polls it)
//                                                  and the scheduled raids (#383, services/legends/raid-schedule.ts)
//   GET /legend-loot/:legendId                     who got what when a legend fell (#863, ./legends-loot.ts)
//   GET /deathrun/map, /own, /board                the areas, records and times of a Deathrun map (#4164, ./deathrun.ts)
//   GET /hunt?map=                                 the card of The Hunt this server has to hide now, and the news lines
//                                                  (#387, services/hunt/game.ts)
//   GET /storms                                    the network Overcharge Storms on now and in the next 24 hours
//                                                  (#1973, services/storms/storms.ts)
//   GET /mvm/star-times?mission&team&x1000&extended  the star times of any mission, for the in-game records (#1893, #1913)
//   GET /mvm/records/missions, /board, /runs/:id   the lists, best runs and runs of the in-game records (#1913, ./mvm-records.ts)
//   POST /mvm/star-times {map, popfile, teamSize, x1000, mods, load, players}
//                                                  how fast an MvM mission and each of its waves must be for 2 to 5 stars,
//                                                  and the best times so far (#1483)
import {
	DodgeballLeaderboardQuery,
	HuntGameQuery,
	HuntGameResponseSchema,
	LegendsGameResponseSchema,
	MvmStarTimesBody,
	MvmStarTimesResponseSchema,
	StormsGameResponseSchema,
} from "@hype/game-contract";
import { Hono } from "hono";

import { validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import {
	dodgeballLeaderboard,
	dodgeballRecords,
} from "../../../services/game/presentation-gamemodes/dodgeball";
import { readStarTimes } from "../../../services/game/presentation-gamemodes/mvm-star-times";
import { gameHunt } from "../../../services/hunt/game";
import { gameLegends } from "../../../services/legends/game-read";
import { raidScheduleFor } from "../../../services/legends/raid-schedule";
import { missionStars } from "../../../services/stats/mission-stars";
import { gameStorms } from "../../../services/storms/storms";
import { onOff } from "../../stats/mission-schemas";
import {
	missionStarsQuery,
	missionStarsResponse,
} from "../../stats/mission-star-schemas";
import { type GameEnv, perServerLimit } from "../auth";
import { deathrunGameRoutes } from "./deathrun";
import { legendLootGameRoutes } from "./legends-loot";
import { mvmRecordsGameRoutes } from "./mvm-records";

export const presentationGamemodesGameRoutes = new Hono<GameEnv>()
	.get(
		"/dodgeball/records",
		perServerLimit("game.dodgeball.records", 120),
		async (c) => c.json(await dodgeballRecords())
	)
	.get(
		"/dodgeball/leaderboard",
		perServerLimit("game.dodgeball.leaderboard", 240),
		validate("query", DodgeballLeaderboardQuery),
		async (c) => c.json(await dodgeballLeaderboard(c.req.valid("query")))
	)
	.get(
		"/legends",
		describe({
			response: LegendsGameResponseSchema,
			summary:
				"The legends awake now, with their loadout and the shared pool left",
			tags: ["game"],
		}),
		perServerLimit("game.legends", 120),
		async (c) => {
			// Scheduled raids (#383): this server's, then the others'.
			const [legends, raids] = await Promise.all([
				gameLegends(),
				raidScheduleFor(c.get("gameServer").address),
			]);
			return c.json({ ...legends, raids });
		}
	)
	.get(
		"/hunt",
		describe({
			response: HuntGameResponseSchema,
			summary: "The Hunt: the card this server has to hide now, and the news",
			tags: ["game"],
		}),
		perServerLimit("game.hunt", 120),
		validate("query", HuntGameQuery),
		async (c) =>
			c.json(await gameHunt(c.get("gameServer")._id, c.req.valid("query").map))
	)
	.get(
		"/storms",
		describe({
			response: StormsGameResponseSchema,
			summary:
				"The Overcharge Storms of every server: on now and in the next 24 hours",
			tags: ["game"],
		}),
		perServerLimit("game.storms", 120),
		async (c) => c.json(await gameStorms())
	)
	.get(
		"/mvm/star-times",
		describe({
			description:
				"What /api/stats/leaderboards/missions/stars answers: the star times of any mission, per team size, for the in-game records.",
			errors: [
				{ code: "VALIDATION_ERROR", status: 400 },
				{ code: "NOT_FOUND", status: 404 },
			],
			response: missionStarsResponse,
			summary: "How fast an MvM mission and its waves must be for each star",
			tags: ["game"],
		}),
		perServerLimit("game.mvm.star-times.read", 120),
		validate("query", missionStarsQuery),
		async (c) => {
			const { extended, x1000, ...wanted } = c.req.valid("query");
			return c.json(
				await missionStars({
					...wanted,
					extended: onOff(extended),
					x1000: onOff(x1000),
				})
			);
		}
	)
	.post(
		"/mvm/star-times",
		describe({
			response: MvmStarTimesResponseSchema,
			summary:
				"The slowest seconds that still get 5, 4, 3 and 2 stars in an MvM mission and in each wave, and the best times",
			tags: ["game"],
		}),
		perServerLimit("game.mvm.star-times", 60),
		validate("json", MvmStarTimesBody),
		async (c) => c.json(await readStarTimes(c.req.valid("json")))
	)
	.route("/deathrun", deathrunGameRoutes)
	.route("/legend-loot", legendLootGameRoutes)
	.route("/mvm/records", mvmRecordsGameRoutes);

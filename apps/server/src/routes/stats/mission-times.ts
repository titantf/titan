// The MvM records (#1443). Mounted on /api/stats/leaderboards by ../stats.ts.
import type { MissionList } from "@hype/contracts/mission-list";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentProfile,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { missionTimesList } from "../../services/stats/mission-records";
import { missionRunDetail } from "../../services/stats/mission-run";
import {
	missionStars,
	myMissionStars,
} from "../../services/stats/mission-stars";
import { missionTimesBoard } from "../../services/stats/mission-times";
import { assertPublicRuns } from "../../services/stats/runner-search";
import { readMissionList } from "./mission-list-read";
import { missionListQuery, missionListResponse } from "./mission-list-schemas";
import {
	missionRunListResponse,
	missionRunResponse,
	missionRunsQuery,
} from "./mission-run-schemas";
import { readMissionRuns, withTeamTags } from "./mission-runs-read";
import {
	missionsQuery,
	missionTimesListResponse,
	missionTimesQuery,
	missionTimesResponse,
	onOff,
} from "./mission-schemas";
import {
	missionStarsQuery,
	missionStarsResponse,
	myMissionStarsResponse,
} from "./mission-star-schemas";
import { publicCache, SCOPE_ERRORS } from "./shared";

export const missionTimeRoutes = new Hono<AppEnv>()
	/** GET /missions?map=mvm_coaltown: the missions with their best times. */
	.get(
		"/missions",
		describe({
			description:
				"With `map` its missions, the ones with a ranked time first; without it every mission with a ranked time, the most played first. `maps` is every map with missions. A map without missions is an empty list. Only ranked runs count: no cheats, skipped waves, staff help, extra cash or changed settings, and started at wave 1. The runs of a mission: /api/stats/leaderboards/missions/board.",
			errors: SCOPE_ERRORS,
			response: missionTimesListResponse,
			summary: "MvM missions with their best times",
			tags: ["stats"],
		}),
		validate("query", missionsQuery),
		async (c) => {
			const { map } = c.req.valid("query");
			const body = await missionTimesList(map);
			publicCache(c);
			return c.json(body);
		}
	)
	/** GET /missions/list?q=ambush&tier=expert&sort=newest: the records. */
	.get(
		"/missions/list",
		describe({
			description:
				"Every MvM mission with its record, to search, filter and sort. `group=map`, the default, has 8 maps on a page with all of their missions that fit, a map where its first mission stands; `group=none` has 24 missions on a page. A page after the last one is the last one. With `mode` the record and the runs are the ones of that mode; without it the record is the one the mission's page opens with. What the order asks for and a mission does not have puts it last. `facets` says how many missions each choice would show with the other choices as they are. With what a player has on each mission: /api/social/profiles/{steamId}/missions/list.",
			errors: SCOPE_ERRORS,
			response: missionListResponse,
			summary: "MvM missions with their records, to filter and sort",
			tags: ["stats"],
		}),
		validate("query", missionListQuery),
		async (c) => {
			const { book: _, ...list } = await readMissionList(c.req.valid("query"));
			publicCache(c);
			return c.json<MissionList>({ ...list, own: null });
		}
	)
	/** GET /missions/board?mission=mvm_coaltown&team=1&x1000=1&extended=1 */
	.get(
		"/missions/board",
		describe({
			description:
				"The best time of each team on one MvM mission, faster first, then the earlier run, and in `waves` the best time of each wave. The time is the won waves added up, so breaks and lost tries do not count; `lostTries` says how many tries were lost. Only ranked runs count, see /api/stats/leaderboards/missions. x1000 is a difficulty of its own, with its own board; so are runs with the extended upgrades. `waveTimes` has the waves of a run. A player whose `wavesPlayed` is below the run's `waves` joined midway. `stars` and `creditGrade` are only on what was saved with them. `older` has the runs from before the ranked rules, apart from the board. `invalid=1` adds the runs that do not count, with the reason. `versions` on a run are the weapon lists it was played on; `version` shows the best times of one version.",
			errors: [...SCOPE_ERRORS, { code: "NOT_FOUND", status: 404 }],
			response: missionTimesResponse,
			summary: "Fastest teams on an MvM mission (top 25), and on each wave",
			tags: ["stats"],
		}),
		validate("query", missionTimesQuery),
		async (c) => {
			const { extended, invalid, x1000, ...wanted } = c.req.valid("query");
			const body = await missionTimesBoard(
				{
					...wanted,
					extended: onOff(extended),
					invalid: onOff(invalid),
					x1000: onOff(x1000),
				},
				withTeamTags
			);
			publicCache(c);
			return c.json(body);
		}
	)
	/** GET /missions/stars?mission=mvm_coaltown&team=1&x1000=1&extended=1 */
	.get(
		"/missions/stars",
		describe({
			description:
				"The slowest seconds that still get 5, 4, 3 and 2 stars, for the whole mission and for each wave, for every team size that has star times, or for `team` only. Times are the won waves added up, as on the board. x1000 and the extended upgrades have star times of their own; `groups` lists the ones there are. Run modifiers change the times, and these are the ones without. A mission without star times is an empty `teams`. Game servers read the same at /api/game/v1/mvm/star-times.",
			errors: [...SCOPE_ERRORS, { code: "NOT_FOUND", status: 404 }],
			response: missionStarsResponse,
			summary: "How fast an MvM mission and its waves must be for each star",
			tags: ["stats"],
		}),
		validate("query", missionStarsQuery),
		async (c) => {
			const { extended, x1000, ...wanted } = c.req.valid("query");
			const body = await missionStars({
				...wanted,
				extended: onOff(extended),
				x1000: onOff(x1000),
			});
			publicCache(c);
			return c.json(body);
		}
	)
	/** GET /missions/mine: the signed-in player's best stars. */
	.get(
		"/missions/mine",
		describe({
			description:
				"The most stars the signed-in player got on each MvM mission, per difficulty. Only ranked runs that were saved with stars count; other missions are not in the list.",
			response: myMissionStarsResponse,
			summary: "Your best stars on each MvM mission",
			tags: ["stats"],
		}),
		requireUser,
		rateLimit({ key: "stats.missions-mine", max: 30, windowMs: 60_000 }),
		async (c) => c.json(await myMissionStars(currentProfile(c).steamId))
	)
	/** GET /missions/runs?q=ada&mode=x1000&class=medic: the finished runs. */
	.get(
		"/missions/runs",
		describe({
			description:
				"Every finished MvM run, 25 on a page, the newest first or in the order of `sort`; a page after the last one is the last one. The choices narrow it down together, and `class` with a player in `player` or `q` is that player with that class. `player` is one player by SteamID64 and never matches a name: a 403 for a private profile, which `q` does not find either; `best=1` with it leaves only their fastest ranked run of each mission and mode. Unranked runs and runs from before the ranked rules are in it too, see `status`. What was not saved is absent and never a zero: older runs have no `server` or `classes`. `maps`, `servers`, `teams` and, once a map or a mission is picked, `missions` are what can be picked. One run with its waves: /api/stats/leaderboards/missions/runs/{id}.",
			errors: [...SCOPE_ERRORS, { code: "FORBIDDEN", status: 403 }],
			response: missionRunListResponse,
			summary: "Finished MvM runs",
			tags: ["stats"],
		}),
		validate("query", missionRunsQuery),
		async (c) => {
			const query = c.req.valid("query");
			if (query.player) {
				await assertPublicRuns(query.player);
			}
			const body = await readMissionRuns(query);
			publicCache(c);
			return c.json(body);
		}
	)
	/** GET /missions/runs/<id>: one run with everything saved about it. */
	.get(
		"/missions/runs/:id",
		describe({
			description:
				"A finished MvM run: every try of every wave with the players in it, their classes and what they did, the same added up for each player, and the server. `stats` says which numbers were saved with this run; the others are absent, never a zero. Players with `finished: false` left before the end. `tries` is empty when no waves were saved.",
			errors: [...SCOPE_ERRORS, { code: "NOT_FOUND", status: 404 }],
			response: missionRunResponse,
			summary: "One MvM run with its waves, players and server",
			tags: ["stats"],
		}),
		validate("param", z.object({ id: objectId })),
		async (c) => {
			const { id } = c.req.valid("param");
			const body = await missionRunDetail(id, withTeamTags);
			publicCache(c);
			return c.json(body);
		}
	);

// Game domain router: the Mann vs. Machine missions of each game server
// (titantf/titan#1488; contract packages/game-contract/src/domains/mvm-missions.ts).
// Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware; each server reads and writes only its own record.
import {
	MvmMissionFileQuery,
	MvmMissionFileResponse,
	MvmMissionsQuery,
	MvmMissionsReportBody,
	MvmMissionsReportResponse,
	MvmMissionsResponse,
} from "@hype/game-contract";
import { Hono } from "hono";

import { validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import {
	missionFilePart,
	missionsForServer,
	recordMissionLoad,
} from "../../../services/servers/mission-pools/game-read";
import { type GameEnv, gameServer, perServerLimit } from "../auth";

export const mvmMissionsGameRoutes = new Hono<GameEnv>()
	.get(
		"/mvm/missions",
		describe({
			response: MvmMissionsResponse,
			summary: "Mann vs. Machine missions the calling server may play",
			tags: ["game"],
		}),
		perServerLimit("game.mvm.missions", 60),
		validate("query", MvmMissionsQuery),
		async (c) =>
			c.json(
				MvmMissionsResponse.parse(
					await missionsForServer(
						String(gameServer(c)._id),
						c.req.valid("query").have
					)
				)
			)
	)
	.get(
		"/mvm/missions/file",
		describe({
			response: MvmMissionFileResponse,
			summary: "One part of a mission file that Titan keeps",
			tags: ["game"],
		}),
		perServerLimit("game.mvm.missions.file", 300),
		validate("query", MvmMissionFileQuery),
		async (c) => {
			const { name, part } = c.req.valid("query");
			return c.json(
				MvmMissionFileResponse.parse(await missionFilePart(name, part))
			);
		}
	)
	.post(
		"/mvm/missions/report",
		describe({
			response: MvmMissionsReportResponse,
			summary: "Report the missions the calling server plays on this map",
			tags: ["game"],
		}),
		perServerLimit("game.mvm.missions.report", 30),
		validate("json", MvmMissionsReportBody),
		async (c) => {
			await recordMissionLoad(gameServer(c)._id, c.req.valid("json"));
			return c.json(MvmMissionsReportResponse.parse({ ok: true }));
		}
	);

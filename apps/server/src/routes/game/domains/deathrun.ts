// Game reads of the Deathrun times (#4164), mounted by ./presentation-gamemodes.ts
// at /deathrun behind the server token. titan-deathrun asks for them.
//
//   GET /deathrun/map?map&group                the start and finish of a map, and its records
//   GET /deathrun/own?map&group&steamId        a player's own best times there
//   GET /deathrun/board?map&group&free&steamId the best runners, and a player's own place
//
// None answers 404: a plugin that gets one talks to a site from before these.
import {
	DeathrunBoardQuery,
	DeathrunBoardResponseSchema,
	DeathrunMapQuery,
	DeathrunMapResponseSchema,
	DeathrunOwnQuery,
	DeathrunOwnResponseSchema,
} from "@hype/game-contract";
import { Hono } from "hono";

import { validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import {
	deathrunBoard,
	deathrunMap,
	deathrunOwn,
} from "../../../services/game/presentation-gamemodes/deathrun";
import { type GameEnv, perServerLimit } from "../auth";

const errors = [{ code: "VALIDATION_ERROR", status: 400 }];

export const deathrunGameRoutes = new Hono<GameEnv>()
	.get(
		"/map",
		describe({
			description:
				"`start` and `finish` are the lowest and the highest corner, null on a map that has none yet: no time is saved there.",
			errors,
			response: DeathrunMapResponseSchema,
			summary: "The start and finish of a Deathrun map, and its records",
			tags: ["game"],
		}),
		perServerLimit("game.deathrun.map", 120),
		validate("query", DeathrunMapQuery),
		async (c) => c.json(await deathrunMap(c.req.valid("query")))
	)
	.get(
		"/own",
		describe({
			errors,
			response: DeathrunOwnResponseSchema,
			summary: "A player's own best times on a Deathrun map",
			tags: ["game"],
		}),
		perServerLimit("game.deathrun.own", 600),
		validate("query", DeathrunOwnQuery),
		async (c) => c.json(await deathrunOwn(c.req.valid("query")))
	)
	.get(
		"/board",
		describe({
			errors,
			response: DeathrunBoardResponseSchema,
			summary: "The ten fastest runners of a Deathrun map",
			tags: ["game"],
		}),
		perServerLimit("game.deathrun.board", 240),
		validate("query", DeathrunBoardQuery),
		async (c) => {
			const { free, ...wanted } = c.req.valid("query");
			return c.json(await deathrunBoard({ ...wanted, free: free === "1" }));
		}
	);

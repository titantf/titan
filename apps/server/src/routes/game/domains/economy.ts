// Game domain router: economy — owned by the economy domain (docs/game/ARCHITECTURE.md
// §15.2). Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /economy/boosts               boosts in force for the calling server (= bootstrap `boosts`)
//   GET /economy/summary              total credits + item value (cached 5 min)
//   GET /players/:steamId64/networth  credits + item value of a player present on the server (cached 60 s)
//   GET /supply/oddities?map=         end-game oddity spawns of a map (legacy law_spawn)
//   GET /supply/faucet                server-side faucet roll ticket (capability `value`, ≤ 6/h)
import { FaucetRollQuery, SteamId64 } from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";

import { HttpError, notFound, validate } from "../../../lib/http";
import {
	presentOnServer,
	privateReadsAllowed,
} from "../../../services/game/core/presence";
import { buildBoostsSection } from "../../../services/game/economy/boosts";
import {
	economySummary,
	FAUCET_ROLLS_PER_HOUR,
	netWorth,
	odditySpawns,
	rollFaucet,
} from "../../../services/game/economy/reads";
import type { GameEnv } from "../auth";
import { gameServer, perServerLimit, requireCapability } from "../auth";

const MAP_RE = /^[A-Za-z0-9_.-]{1,128}$/u;

export const economyGameRoutes = new Hono<GameEnv>()
	.get(
		"/economy/boosts",
		perServerLimit("game.economy.boosts", 120),
		async (c) => c.json(await buildBoostsSection(gameServer(c)))
	)
	.get(
		"/economy/summary",
		perServerLimit("game.economy.summary", 60),
		async (c) => c.json(await economySummary())
	)
	.get(
		"/players/:steamId64/networth",
		perServerLimit("game.economy.networth", 120),
		validate("param", z.object({ steamId64: SteamId64 })),
		async (c) => {
			const { steamId64 } = c.req.valid("param");
			const server = gameServer(c);
			// Credits are private (wallet section): only for players on this server.
			if (!privateReadsAllowed(server)) {
				throw new HttpError(
					403,
					"FORBIDDEN_CAPABILITY",
					"This server may not read private player data."
				);
			}
			const present = await presentOnServer(
				server._id,
				[steamId64],
				new Date()
			);
			if (!present.has(steamId64)) {
				throw new HttpError(403, "NOT_PRESENT", "Player is not on this server");
			}
			const value = await netWorth(steamId64);
			if (!value) {
				throw notFound("Unknown player");
			}
			return c.json(value);
		}
	)
	.get(
		"/supply/oddities",
		perServerLimit("game.supply.oddities", 60),
		validate(
			"query",
			z.object({ map: z.string().regex(MAP_RE, "Invalid map") })
		),
		async (c) => c.json(await odditySpawns(c.req.valid("query").map))
	)
	.get(
		"/supply/faucet",
		requireCapability("value"),
		perServerLimit("game.supply.faucet", 30),
		validate("query", FaucetRollQuery),
		async (c) => {
			const roll = await rollFaucet(gameServer(c), {
				tier: c.req.valid("query").tier,
			});
			if (!roll) {
				throw new HttpError(
					429,
					"RATE_LIMITED",
					`At most ${FAUCET_ROLLS_PER_HOUR} faucets per hour`
				);
			}
			return c.json(roll);
		}
	);

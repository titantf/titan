// Game API: the settings that are new to a player (#3001), for the "New" marks
// of `!settings` and `!today`. It only reads: what the player opened comes as
// the event `player.settings.seen`.
import { NewSettingsResponse, SteamId64 } from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";

import { validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import { newSettingsOf } from "../../../services/game/players-chat/new-settings";
import { type GameEnv, perServerLimit } from "../auth";
import { assertPrivateRead } from "../private-reads";

export const newSettingsGameRoutes = new Hono<GameEnv>().get(
	"/players/:steamId64/new-settings",
	describe({
		response: NewSettingsResponse,
		summary: "Settings that are new to a present player",
	}),
	perServerLimit("game.new-settings", 240),
	validate("param", z.object({ steamId64: SteamId64 })),
	async (c) => {
		const { steamId64 } = c.req.valid("param");
		await assertPrivateRead(c, steamId64);
		const body: NewSettingsResponse = { keys: await newSettingsOf(steamId64) };
		c.header("cache-control", "no-store");
		return c.json(body);
	}
);

// Helpers shared by the guild routes (../guilds.ts and ./contracts.ts).

import { guildTagSchema } from "@hype/contracts/guilds";
import type { Context } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentProfile,
	currentUser,
	rateLimit,
} from "../../lib/http";
import type { GuildActor } from "../../services/guilds/guards";

export const tagParam = z.object({ tag: guildTagSchema });

/** Who is acting: the signed-in user with their profile's SteamID and name. */
export function actorOf(c: Context<AppEnv>): GuildActor {
	const user = currentUser(c);
	const profile = currentProfile(c);
	return {
		id: user.id,
		name: profile.name || user.name,
		role: user.role,
		steamId: profile.steamId,
	};
}

/** Mutation rate limit per user (abuse guard; normal use is far below it). */
export const mutationLimit = (key: string, max = 30) =>
	rateLimit({ key: `guilds.${key}`, max, windowMs: 60_000 });

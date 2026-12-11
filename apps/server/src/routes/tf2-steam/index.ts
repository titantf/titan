// The TF2 Steam reads: finding a TF2 player and what each class of theirs has
// equipped in TF2 itself, read from Steam with the server's own Web API key
// (services/tf2/steam). Mounted at /api/tf2/steam behind
// TF2_STEAM_API_ENABLED (routes/index.ts; off, every route answers 404
// FEATURE_OFF). Shapes are @hype/contracts/tf2-steam.
//
//   GET /status                      anyone  whether the player search can be used
//   GET /players/resolve?q=          anyone  the player behind an id, link or name
//   GET /players/:steamId/equipped   anyone  what each class of a player wears
//   GET /me/equipped[?refresh=true]  user    the signed-in player's own, by the
//                                            session's linked Steam account
//
// Reads that may ask Steam are limited per account, or per address signed
// out (./limits.ts), and every Steam call also takes from the site's call
// budget. No answer, error or log carries the API key: Steam failures are
// fixed messages (services/tf2/steam/errors.ts).

import { steamId64Schema } from "@hype/contracts/tf2-shared/ids";
import { noQuerySchema } from "@hype/contracts/tf2-shared/query";
import type {
	PlayerEquipped,
	ResolvedPlayer,
	SteamStatus,
} from "@hype/contracts/tf2-steam";
import {
	equippedParamSchema,
	ownEquippedQuerySchema,
	playerEquippedSchema,
	resolvedPlayerSchema,
	resolvePlayerQuerySchema,
	steamStatusSchema,
} from "@hype/contracts/tf2-steam";
import { Hono } from "hono";
import type { AppContext, AppEnv } from "../../lib/http";
import { cacheFor, currentUser, requireUser, validate } from "../../lib/http";
import type { RouteError } from "../../lib/route-meta";
import { describe } from "../../lib/route-meta";
import { steamAccountRequired } from "../../services/tf2/steam/errors";
import {
	equippedOf,
	findPlayer,
	ownEquipped,
	steamStatus,
} from "../../services/tf2/steam/service";
import { refreshLimit, statusLimit, steamReadLimit } from "./limits";

/** The status changes only with the server's configuration. */
const STATUS_CACHE_SECONDS = 30;

const tags = ["tf2-steam"];

/** What any read that asks Steam may answer. */
const STEAM_ERRORS: RouteError[] = [
	{ code: "VALIDATION_ERROR", status: 400 },
	{ code: "NOT_FOUND", status: 404 },
	{
		code: "STEAM_UNAVAILABLE",
		description: "Steam did not answer, or answered with something unreadable",
		status: 502,
	},
	{
		code: "STEAM_NOT_CONFIGURED",
		description: "The server has no Steam Web API key, or Steam refused it",
		status: 503,
	},
	{
		code: "STEAM_RATE_LIMITED",
		description: "Steam, or the site's call budget, says wait (Retry-After)",
		status: 503,
	},
];

const EQUIPPED_ERRORS: RouteError[] = [
	...STEAM_ERRORS,
	{ code: "TF2_CATALOG_UNAVAILABLE", status: 503 },
];

/** The signed-in user's linked Steam account; 403 without one. Never a request field. */
function sessionSteamId(c: AppContext): string {
	currentUser(c);
	const steamId = steamId64Schema.safeParse(c.get("profile")?.steamId);
	if (!steamId.success) {
		throw steamAccountRequired();
	}
	return steamId.data;
}

export const tf2SteamRoutes = new Hono<AppEnv>()
	.get(
		"/status",
		describe({
			errors: [{ code: "VALIDATION_ERROR", status: 400 }],
			response: steamStatusSchema,
			summary: "Whether the TF2 player search can be used on this server",
			tags,
		}),
		statusLimit,
		validate("query", noQuerySchema),
		(c) => {
			const status: SteamStatus = steamStatus();
			cacheFor(c, STATUS_CACHE_SECONDS);
			return c.json(status);
		}
	)
	.get(
		"/players/resolve",
		describe({
			errors: STEAM_ERRORS,
			response: resolvedPlayerSchema,
			summary:
				"The TF2 player behind a SteamID64, a steamcommunity.com profile link or a name",
			tags,
		}),
		steamReadLimit,
		validate("query", resolvePlayerQuerySchema),
		async (c) => {
			const player: ResolvedPlayer = await findPlayer(c.req.valid("query").q);
			return c.json(player);
		}
	)
	.get(
		"/players/:steamId/equipped",
		describe({
			description:
				"Empty and private when the Steam backpack is private or the player keeps their titan.tf profile or inventory private.",
			errors: EQUIPPED_ERRORS,
			response: playerEquippedSchema,
			summary: "What each class of a TF2 player has equipped",
			tags,
		}),
		steamReadLimit,
		validate("param", equippedParamSchema),
		validate("query", noQuerySchema),
		async (c) => {
			const equipped: PlayerEquipped = await equippedOf(
				c.req.valid("param").steamId,
				c.get("user")?.id ?? null
			);
			return c.json(equipped);
		}
	)
	.get(
		"/me/equipped",
		describe({
			description:
				"The Steam account is the session's linked one. ?refresh=true asks Steam again unless the last read is under a minute old.",
			errors: [
				...EQUIPPED_ERRORS,
				{ code: "STEAM_ACCOUNT_REQUIRED", status: 403 },
			],
			response: playerEquippedSchema,
			summary: "What each class of the signed-in player has equipped",
			tags,
		}),
		requireUser,
		steamReadLimit,
		refreshLimit,
		validate("query", ownEquippedQuerySchema),
		async (c) => {
			const steamId = sessionSteamId(c);
			const equipped: PlayerEquipped = await ownEquipped(
				steamId,
				c.req.valid("query").refresh === "true"
			);
			return c.json(equipped);
		}
	);

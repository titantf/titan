// Work package: oauth-apps
//
// The public read API for registered apps (#539), version 1. Mounted at
// /api/v1.
//
//   GET /servers              every listed server with its live state
//   GET /players/:steamId     one player's public profile
//
// The credential is an app's own token (`Authorization: Bearer titan_token_…`,
// services/oauth-apps/app-token.ts). No session or cookie counts, and the
// answers hold only what titan.tf shows a signed-out visitor. The shapes only
// grow; a change that breaks one is a /api/v2.
import { PUBLIC_API_LIMIT_PER_MINUTE } from "@hype/contracts/oauth-apps-limits";
import {
	publicPlayerSchema,
	publicServerListSchema,
} from "@hype/contracts/public-api";
import { isSteamId64 } from "@hype/db/lib/steamid";
import type { Context } from "hono";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";

import { type AppEnv, rateLimit, unauthorized, validate } from "../lib/http";
import { describe, documentAuth } from "../lib/route-meta";
import { appOfToken } from "../services/oauth-apps/app-token";
import {
	publicPlayer,
	publicServers,
} from "../services/oauth-apps/public-views";

/** Before the token is looked up, so guesses are limited too. */
const guessLimit = rateLimit({
	by: "ip",
	key: "api.v1.ip",
	max: 600,
	store: "memory",
	windowMs: 60_000,
});

/** The app of a request, once `requireApp` let it through. */
const apps = new WeakMap<Request, string>();

const requireApp = createMiddleware<AppEnv>(async (c, next) => {
	const clientId = await appOfToken(c.req.header("authorization"));
	if (!clientId) {
		c.header("WWW-Authenticate", 'Bearer error="invalid_token"');
		throw unauthorized("Send a valid app token");
	}
	apps.set(c.req.raw, clientId);
	await next();
});

const appLimit = rateLimit({
	by: (c: Context<AppEnv>) => `app:${apps.get(c.req.raw) ?? "none"}`,
	key: "api.v1",
	max: PUBLIC_API_LIMIT_PER_MINUTE,
	windowMs: 60_000,
});

const steamIdParam = z.object({
	steamId: z.string().refine(isSteamId64, "Not a SteamID64"),
});

const TOKEN_NOTE = `Needs an app token: \`Authorization: Bearer titan_token_…\`, from \`POST /api/auth/oauth2/token\` with \`grant_type=client_credentials\`. ${PUBLIC_API_LIMIT_PER_MINUTE} requests a minute for each app.`;

const tokenError = { code: "UNAUTHORIZED", status: 401 } as const;

export const publicApiV1Routes = new Hono<AppEnv>()
	.get(
		"/servers",
		describe({
			description: `${TOKEN_NOTE} The answer is at most 5 seconds old.`,
			errors: [tokenError],
			response: publicServerListSchema,
			summary: "Every Titan server with its live state",
			tags: ["public-api"],
		}),
		documentAuth({ role: "app", schemes: ["app"] }),
		guessLimit,
		requireApp,
		appLimit,
		async (c) => c.json(await publicServers())
	)
	.get(
		"/players/:steamId",
		describe({
			description: `${TOKEN_NOTE} A private profile answers with name, avatar and level only.`,
			errors: [tokenError, { code: "NOT_FOUND", status: 404 }],
			response: publicPlayerSchema,
			summary: "One player's public profile",
			tags: ["public-api"],
		}),
		documentAuth({ role: "app", schemes: ["app"] }),
		guessLimit,
		requireApp,
		appLimit,
		validate("param", steamIdParam),
		async (c) => c.json(await publicPlayer(c.req.valid("param").steamId))
	);

// MOTD single sign-on (ARCHITECTURE.md §9.5): the most sensitive endpoint,
// because it turns a server token into a web session. Rules:
// - capability `sso` (official servers only; enforced by the route);
// - the player has an open session on the CALLING server seen < 2 min ago;
// - never for a user with role >= mod;
// - at most one token per steamId per 30 s; TTL 60 s; single use;
// - the minted Better Auth session is scoped (`game-motd`, 2 h, read-only
//   allow-list in `lib/http.ts`).
import { createHash, createHmac, randomBytes } from "node:crypto";

import { hasRole } from "@hype/auth";
import { GameMotdTokenModel, GamePresenceModel, UserModel } from "@hype/db";

import { ENV } from "../../../env.server";
import { GameRejection } from "./errors";
import type { GameServerCtx } from "./types";

export const MOTD_TOKEN_TTL_SECONDS = 60;
export const MOTD_TOKEN_COOLDOWN_SECONDS = 30;
export const MOTD_PRESENCE_FRESH_SECONDS = 120;
export const MOTD_SESSION_SECONDS = 2 * 3600;

const hashToken = (token: string) =>
	createHash("sha256").update(token).digest("hex");

/** Allow-listed relative redirect targets after the exchange. */
const REDIRECT_RE = /^\/(?!\/)[A-Za-z0-9/_\-.?=&%]{0,200}$/u;

export function safeRedirect(path: string | undefined | null): string {
	if (!(path && REDIRECT_RE.test(path)) || path.includes("..")) {
		return "/";
	}
	return path;
}

export async function mintMotdToken(
	server: GameServerCtx,
	steamId: string,
	redirect: string | undefined,
	now = new Date()
): Promise<{ expiresAt: Date; token: string }> {
	const presence = await GamePresenceModel.findOne({
		endedAt: null,
		lastSeenAt: {
			$gte: new Date(now.getTime() - MOTD_PRESENCE_FRESH_SECONDS * 1000),
		},
		serverId: server._id,
		steamId,
	})
		.select("userId")
		.lean();
	if (!presence?.userId) {
		throw new GameRejection(
			"NOT_PRESENT",
			"No fresh session on this server",
			404
		);
	}
	const user = await UserModel.findById(presence.userId)
		.select("role banned")
		.lean<{ banned?: boolean; role?: string }>();
	if (!user || user.banned) {
		throw new GameRejection("FORBIDDEN", "User cannot sign in", 403);
	}
	if (hasRole(user.role ?? "user", "mod")) {
		throw new GameRejection(
			"ROLE",
			"Staff accounts must sign in with Steam",
			403
		);
	}
	const recent = await GameMotdTokenModel.exists({
		createdAt: {
			$gt: new Date(now.getTime() - MOTD_TOKEN_COOLDOWN_SECONDS * 1000),
		},
		steamId,
	});
	if (recent) {
		throw new GameRejection("RATE_LIMITED", "A token was minted recently", 429);
	}
	const token = randomBytes(32).toString("base64url");
	const expiresAt = new Date(now.getTime() + MOTD_TOKEN_TTL_SECONDS * 1000);
	await GameMotdTokenModel.create({
		createdAt: now,
		expiresAt,
		redirect: safeRedirect(redirect),
		serverId: server._id,
		steamId,
		tokenHash: hashToken(token),
		userId: presence.userId,
	});
	return { expiresAt, token };
}

const TRAILING_SLASH_RE = /\/+$/u;

/** Public web origin (`BETTER_AUTH_URL`; `/api/*` is proxied there). */
export const webOrigin = () =>
	ENV.BETTER_AUTH_URL.replace(TRAILING_SLASH_RE, "");

/**
 * `mintMotdToken` + the one-time landing URL handed to the plugin
 * (`POST /players/:id/motd-token`, `GET /players/:id/motd-link`).
 * Rejections carry their HTTP status (404 NOT_PRESENT, 403 FORBIDDEN/ROLE,
 * 429 RATE_LIMITED).
 */
export async function mintMotdLink(
	server: GameServerCtx,
	steamId: string,
	redirect: string | undefined
): Promise<{ expiresAt: number; url: string }> {
	const { expiresAt, token } = await mintMotdToken(server, steamId, redirect);
	return {
		expiresAt: Math.floor(expiresAt.getTime() / 1000),
		url: `${webOrigin()}/api/game/v1/public/motd/${token}`,
	};
}

const TOKEN_RE = /^[A-Za-z0-9_-]{20,100}$/u;

/** Claim a token once (atomic). Null when unknown, used or expired. */
export function claimMotdToken(token: string, now = new Date()) {
	if (!TOKEN_RE.test(token)) {
		return Promise.resolve(null);
	}
	return GameMotdTokenModel.findOneAndUpdate(
		{ expiresAt: { $gt: now }, tokenHash: hashToken(token), usedAt: null },
		{ $set: { usedAt: now } },
		{ returnDocument: "after" }
	).lean();
}

/** Better Auth signed-cookie value `<value>.<base64 HMAC-SHA256>` (URI-encode when serialising). */
export function signCookieValue(value: string, secret: string): string {
	const signature = createHmac("sha256", secret).update(value).digest("base64");
	return `${value}.${signature}`;
}

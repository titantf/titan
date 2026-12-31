// A banned player's own appeal, open during a ban (lib/ban-gate.ts). Mounted
// at /api/core/bans by ../core.ts, next to the Ban Board.
//
//   GET  /appeal?token=&number=   one appeal as a conversation (the latest
//                                 without `number`), the others, the ban
//   POST /appeal                  send an appeal
//   POST /appeal/replies          answer on the open appeal
//
// Appeals are their own records since #1629; staff read and decide them at
// /admin/ban-appeals (../admin/ban-appeals.ts).
//
// The credential is the ban token (a banned player can not sign in; the
// SteamID was verified by Steam OpenID at the refused sign-in) or, without
// one, a session the ban locked out (#835), for its own account only.
import { verifyBanToken } from "@hype/auth/lib/ban-token";
import {
	banAppealReplyResponse,
	banAppealResponse,
	banAppealSentResponse,
} from "@hype/contracts/ban-appeal";
import { UserModel } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";

import { ENV } from "../../env.server";
import {
	type AppContext,
	type AppEnv,
	HttpError,
	rateLimit,
	tooManyRequests,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { hitMongo } from "../../lib/rate-limit";
import { describe, documentAuth } from "../../lib/route-meta";
import { cleanText } from "../../lib/sanitize";
import { text } from "../../lib/text-schemas";
import { type BanInfo, getActiveBan } from "../../services/core/bans";
import {
	createBanAppeal,
	ownBanAppeals,
	replyToBanAppeal,
} from "../../services/support/ban-appeals";
import { MAX_TEXT } from "../../services/support/constants";
import type { Actor } from "../../services/support/tickets";

const TEN_MINUTES = 10 * 60_000;
/** Replies of one player per ten minutes, from any address. */
const REPLIES_PER_ACCOUNT = 10;

const tokenSchema = z.string().max(128).optional();

/** The player asking: the ban token's, else the signed-in one's own. */
function callerSteamId(c: AppContext, token?: string): string {
	const own = c.get("user")?.steamId;
	const ownId = typeof own === "string" && own ? own : null;
	const steamId = token ? verifyBanToken(ENV.BETTER_AUTH_SECRET, token) : ownId;
	if (!steamId) {
		throw new HttpError(
			401,
			"BAN_TOKEN_INVALID",
			"This link expired. Sign in with Steam again to see your ban."
		);
	}
	return steamId;
}

/**
 * The caller's account (null when none exists) and the ban that holds now, on
 * any server: a ban on some servers can be appealed as well.
 */
async function appellant(
	steamId: string
): Promise<{ actor: Actor | null; ban: BanInfo | null }> {
	const [user, ban] = await Promise.all([
		UserModel.findOne({ steamId }).select({ _id: 1, name: 1 }).lean(),
		getActiveBan(steamId, new Date(), "any"),
	]);
	return {
		actor: user
			? { name: user.name, role: "user", steamId, userId: String(user._id) }
			: null,
		ban,
	};
}

/** The caller while their ban holds: only then can they appeal or answer. */
async function bannedAppellant(steamId: string): Promise<Actor> {
	const { actor, ban } = await appellant(steamId);
	if (!(actor && ban)) {
		throw new HttpError(409, "NOT_BANNED", "This account is not banned");
	}
	return actor;
}

export const banAppealRoutes = new Hono<AppEnv>()
	/** GET /api/core/bans/appeal?token= → your appeals; still readable once the ban is over. */
	.get(
		"/appeal",
		describe({
			errors: [{ code: "BAN_TOKEN_INVALID", status: 401 }],
			response: banAppealResponse,
			summary:
				"Your ban appeals: one with the staff replies (the latest, or `number`), the others, and the ban that holds now. Needs the ban token of a refused sign-in or your own session.",
			tags: ["core"],
		}),
		// Checked in the handler: a ban token stands in for the session.
		documentAuth({ role: "user", schemes: ["session"] }),
		rateLimit({
			by: "ip",
			key: "core.ban-appeal-read",
			max: 30,
			store: "memory",
			windowMs: 60_000,
		}),
		validate(
			"query",
			z.object({
				number: z.coerce
					.number()
					.int()
					.positive()
					.max(2_147_483_647)
					.optional(),
				token: tokenSchema,
			})
		),
		async (c) => {
			const { number, token } = c.req.valid("query");
			const { actor, ban } = await appellant(callerSteamId(c, token));
			c.header("Cache-Control", "private, no-store");
			return c.json(
				await ownBanAppeals(actor?.userId ?? null, { ban, number })
			);
		}
	)
	/**
	 * POST /api/core/bans/appeal { token?, message } → { number, created }.
	 * One open appeal at a time; it opens the staff vote.
	 */
	.post(
		"/appeal",
		describe({
			errors: [
				{ code: "BAN_TOKEN_INVALID", status: 401 },
				{ code: "NOT_BANNED", status: 409 },
			],
			response: banAppealSentResponse,
			status: 201,
			summary:
				"Appeal the ban that holds now. With an appeal still open nothing new is sent: the answer is 200 with that appeal's number and `created: false`. Needs the ban token of a refused sign-in or your own session.",
			tags: ["core"],
		}),
		// Checked in the handler: a ban token stands in for the session.
		documentAuth({ role: "user", schemes: ["session"] }),
		rateLimit({
			by: "ip",
			ipv6Prefix: 56,
			key: "core.ban-appeal",
			max: 5,
			windowMs: TEN_MINUTES,
		}),
		validate(
			"json",
			z.object({
				message: z
					.string()
					.max(MAX_TEXT * 2)
					.transform((s) => cleanText(s.replace(/\r/g, ""), MAX_TEXT))
					.pipe(
						z.string().min(20, "Tell us why the ban is wrong").max(MAX_TEXT)
					),
				token: tokenSchema,
			})
		),
		async (c) => {
			const { message, token } = c.req.valid("json");
			const actor = await bannedAppellant(callerSteamId(c, token));
			const result = await createBanAppeal(actor, message);
			return c.json(result, result.created ? 201 : 200);
		}
	)
	/** POST /api/core/bans/appeal/replies { token?, number, message }: staff get the usual alert. */
	.post(
		"/appeal/replies",
		describe({
			errors: [
				{ code: "BAN_TOKEN_INVALID", status: 401 },
				{ code: "NOT_FOUND", status: 404 },
				{ code: "NOT_BANNED", status: 409 },
				{ code: "APPEAL_CLOSED", status: 409 },
			],
			response: banAppealReplyResponse,
			status: 201,
			summary:
				"Answer on your own open ban appeal. Needs the ban token of a refused sign-in or your own session.",
			tags: ["core"],
		}),
		// Checked in the handler: a ban token stands in for the session.
		documentAuth({ role: "user", schemes: ["session"] }),
		rateLimit({
			by: "ip",
			ipv6Prefix: 56,
			key: "core.ban-appeal-reply",
			max: 20,
			windowMs: TEN_MINUTES,
		}),
		// A double press or a retry posts the reply once. Without a session the
		// ban token in the body tells players apart: another body never replays.
		idempotent({ required: false }),
		validate(
			"json",
			z.object({
				message: text(MAX_TEXT),
				number: z.number().int().positive().max(2_147_483_647),
				token: tokenSchema,
			})
		),
		async (c) => {
			const { message, number, token } = c.req.valid("json");
			const steamId = callerSteamId(c, token);
			const { count, resetAt } = await hitMongo(
				`core.ban-appeal-reply:account:${steamId}`,
				TEN_MINUTES
			);
			if (count > REPLIES_PER_ACCOUNT) {
				throw tooManyRequests(undefined, resetAt);
			}
			const actor = await bannedAppellant(steamId);
			return c.json(await replyToBanAppeal(actor, number, message), 201);
		}
	);

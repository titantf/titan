// Profile endpoints (profiles.php, profile.php, load_profile_comments.php,
// post_profile_comment.php). Profile timelines use GET /feed?author=.

import {
	type PlayerLevelsResponse,
	playerLevelsResponseSchema,
} from "@hype/contracts/player-levels";
import {
	analysisQuerySchema,
	contentBodySchema,
	PROFILE_COMMENT_MAX_LENGTH,
} from "@hype/contracts/social";
import { cursorQuerySchema, pageQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import {
	type AppEnv,
	cacheFor,
	currentProfile,
	forbidden,
	notFound,
	objectId,
	rateLimit,
	requireRole,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import { searchProfiles } from "../../services/social/directory";
import { playerLevelsFor } from "../../services/social/player-levels";
import { profileActivity } from "../../services/social/profile-activity";
import {
	listSessions,
	profileAnalysis,
} from "../../services/social/profile-analysis";
import {
	listUserThreads,
	recentChat,
} from "../../services/social/profile-extras";
import {
	canViewProfile,
	getProfileView,
	loadProfileDoc,
	resolveProfile,
} from "../../services/social/profiles";
import {
	addWallComment,
	deleteWallComment,
	listWallComments,
} from "../../services/social/wall";
import { actorOf, viewerOf } from "./context";

const STEAMID64_RE = /^\d{17}$/;

const steamIdParam = z.object({
	steamId: z.string().regex(STEAMID64_RE, "Invalid SteamID64"),
});

async function assertViewable(
	steamId: string,
	viewer: ReturnType<typeof viewerOf>
) {
	const profile = await loadProfileDoc(steamId);
	if (!canViewProfile(profile, viewer)) {
		throw forbidden("This profile is private.");
	}
	return profile;
}

export const profileRoutes = new Hono<AppEnv>()
	/** GET /profiles?q=&page=&limit= — directory / name search. */
	.get(
		"/",
		validate(
			"query",
			pageQuerySchema.extend({ q: z.string().trim().max(64).optional() })
		),
		async (c) => {
			const { limit, page, q } = c.req.valid("query");
			return c.json(await searchProfiles(q || undefined, page, limit));
		}
	)
	/** GET /profiles/me → { steamId } (profile.php shortcut). */
	.get("/me", requireUser, (c) =>
		c.json({ steamId: currentProfile(c).steamId })
	)
	/** GET /profiles/resolve?key= → { steamId } — by SteamID (any format), legacy id, custom URL or username. */
	.get(
		"/resolve",
		validate("query", z.object({ key: z.string().trim().min(1).max(64) })),
		async (c) => {
			const ref = await resolveProfile(c.req.valid("query").key);
			if (!ref) {
				throw notFound("This profile does not exist.");
			}
			return c.json({ steamId: ref.steamId });
		}
	)
	/** GET /profiles/:steamId → profile view (or { viewable: false } when private). */
	.get("/:steamId", validate("param", steamIdParam), async (c) =>
		c.json(await getProfileView(c.req.valid("param").steamId, viewerOf(c)))
	)
	/** GET /profiles/:steamId/levels → career, season, collector and battle pass levels. */
	.get(
		"/:steamId/levels",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: playerLevelsResponseSchema,
			summary:
				"A player's levels: career, season, item and card collector, battle pass (null: none; a private profile shows only the career level, except to its owner and staff)",
			tags: ["social"],
		}),
		validate("param", steamIdParam),
		async (c) => {
			const res = await playerLevelsFor(
				c.req.valid("param").steamId,
				viewerOf(c)
			);
			// A private profile or inventory answers per viewer: it keeps the
			// API's default `private, no-store`.
			if (res.shared) {
				cacheFor(c, 60, { staleWhileRevalidate: 300 });
			}
			const body: PlayerLevelsResponse = res.body;
			return c.json(body);
		}
	)
	/** GET /profiles/:steamId/comments?cursor&limit (load_profile_comments.php). */
	.get(
		"/:steamId/comments",
		validate("param", steamIdParam),
		validate("query", cursorQuerySchema),
		async (c) => {
			const { cursor, limit } = c.req.valid("query");
			return c.json(
				await listWallComments(
					c.req.valid("param").steamId,
					viewerOf(c),
					cursor,
					limit
				)
			);
		}
	)
	/** POST /profiles/:steamId/comments { content } (post_profile_comment.php). */
	.post(
		"/:steamId/comments",
		describe({ status: 201 }),
		requireUser,
		rateLimit({ key: "social.profile_comment", max: 5, windowMs: 60_000 }),
		idempotent(),
		validate("param", steamIdParam),
		validate("json", contentBodySchema(PROFILE_COMMENT_MAX_LENGTH)),
		async (c) =>
			c.json(
				{
					comment: await addWallComment(
						actorOf(c),
						c.req.valid("param").steamId,
						c.req.valid("json").content
					),
				},
				201
			)
	)
	/** GET /profiles/:steamId/threads?page&limit&category (load_user_threads.php). */
	.get(
		"/:steamId/threads",
		validate("param", steamIdParam),
		validate(
			"query",
			pageQuerySchema.extend({
				category: objectId.optional(),
				limit: z.coerce.number().int().min(1).max(50).default(15),
			})
		),
		async (c) => {
			const profile = await assertViewable(
				c.req.valid("param").steamId,
				viewerOf(c)
			);
			return c.json(
				await listUserThreads(profile.userId, c.req.valid("query"))
			);
		}
	)
	/** GET /profiles/:steamId/analysis?range=day|week|month|all (legacy Analysis tab). */
	.get(
		"/:steamId/analysis",
		validate("param", steamIdParam),
		validate("query", analysisQuerySchema),
		async (c) => {
			const { steamId } = c.req.valid("param");
			await assertViewable(steamId, viewerOf(c));
			return c.json(await profileAnalysis(steamId, c.req.valid("query").range));
		}
	)
	/** GET /profiles/:steamId/activity: play per UTC day for the last 53 weeks (profile graph). */
	.get(
		"/:steamId/activity",
		describe({
			response: z.object({
				days: z.array(
					z.object({
						date: z.string(),
						seconds: z.number(),
						sessions: z.number(),
						xp: z.number().optional(),
					})
				),
				from: z.string(),
				to: z.string(),
			}),
			summary: "Play and XP per UTC day for the last 53 weeks (profile graph)",
		}),
		validate("param", steamIdParam),
		async (c) => {
			const { steamId } = c.req.valid("param");
			await assertViewable(steamId, viewerOf(c));
			return c.json(await profileActivity(steamId));
		}
	)
	/** GET /profiles/:steamId/sessions?cursor&limit (legacy Sessions tab). */
	.get(
		"/:steamId/sessions",
		validate("param", steamIdParam),
		validate("query", cursorQuerySchema),
		async (c) => {
			const { steamId } = c.req.valid("param");
			await assertViewable(steamId, viewerOf(c));
			const { cursor, limit } = c.req.valid("query");
			return c.json(await listSessions(steamId, cursor, limit));
		}
	)
	/** GET /profiles/:steamId/chat — last 50 chat messages (legacy Chat tab; staff only). */
	.get(
		"/:steamId/chat",
		requireRole("mod"),
		validate("param", steamIdParam),
		async (c) =>
			c.json({ items: await recentChat(c.req.valid("param").steamId) })
	)
	/** DELETE /profiles/comments/:id — author, wall owner or moderator. */
	.delete(
		"/comments/:id",
		requireUser,
		idempotent({ required: false }),
		validate("param", z.object({ id: objectId })),
		async (c) => {
			const { id } = c.req.valid("param");
			// A staff delete (deleted=2) is written to the staff log by the service.
			await deleteWallComment(actorOf(c), id, { staff: staffActorOf(c) });
			return c.json({ ok: true });
		}
	);

// Profile endpoints (profiles.php, profile.php, load_profile_comments.php,
// post_profile_comment.php). Profile timelines use GET /feed?author=.

import type { FeaturedStatsView } from "@hype/contracts/featured-stats";
import { linkCardChoiceSchema } from "@hype/contracts/link-card-schemas";
import {
	type MemberCardResponse,
	memberCardResponseSchema,
} from "@hype/contracts/member-card";
import type { PlayerMissionTimes } from "@hype/contracts/mission-times";
import {
	type PlayerLevelsResponse,
	playerLevelsResponseSchema,
} from "@hype/contracts/player-levels";
import { profileRepliesPageSchema } from "@hype/contracts/profile-replies";
import { profileTradesSchema } from "@hype/contracts/profile-trades";
import {
	analysisQuerySchema,
	contentBodySchema,
	POST_MAX_LENGTH,
	replyOptionsSchema,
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
import { featuredStatsFor } from "../../services/social/featured-stats";
import { memberCardOf } from "../../services/social/member-card";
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
import { loadProfileOwner } from "../../services/social/profile-owner";
import { listProfileReplies } from "../../services/social/profile-replies";
import {
	canViewTrades,
	profileTrades,
} from "../../services/social/profile-trades";
import {
	canViewProfile,
	getProfilePage,
	resolveProfile,
} from "../../services/social/profiles";
import {
	addWallComment,
	deleteWallComment,
	listWallComments,
} from "../../services/social/wall";
import { playerMissionTimes } from "../../services/stats/player-missions";
import { featuredStatsViewSchema } from "../me/featured-stats";
import {
	deathrunQuery,
	deathrunResponse,
	readDeathrun,
} from "../stats/deathrun";
import {
	missionRunListResponse,
	missionRunsQuery,
} from "../stats/mission-run-schemas";
import { readMissionRuns } from "../stats/mission-runs-read";
import { missionInvalid, missionPlayedOn } from "../stats/mission-schemas";
import { actorOf, viewerOf } from "./context";

const STEAMID64_RE = /^\d{17}$/;

const steamIdParam = z.object({
	steamId: z.string().regex(STEAMID64_RE, "Invalid SteamID64"),
});

const missionTimeFields = {
	...missionPlayedOn,
	completedAt: z.string(),
	exact: z
		.literal(true)
		.optional()
		.describe("`seconds` is known to the millisecond"),
	extended: z.boolean().describe("Played with the extended upgrades"),
	id: z.string().describe("The mission's popfile name, lower case"),
	map: z.string(),
	name: z.string(),
	seconds: z.number(),
	teamSize: z.number().optional(),
	x1000: z.boolean(),
};

const playerMissionTimesSchema = z.object({
	invalid: z
		.array(
			z.object({
				...missionTimeFields,
				invalid: missionInvalid,
				runId: z.string().describe("The run's own id"),
			})
		)
		.describe("Their newest 12 runs that do not count, with the reason"),
	items: z.array(
		z.object({
			...missionTimeFields,
			record: z.boolean().describe("Nobody was faster in this group"),
			stars: z.number().optional(),
		})
	),
	runs: z
		.object({
			bestRank: z.number().nullable().describe("null without a ranked run"),
			missions: z.number().describe("Different missions finished"),
			records: z.number().describe("Boards their team is first on"),
			runs: z.number(),
			stars: z.number().describe("The most of each mission and mode"),
		})
		.describe("All their finished runs that count, added up"),
	total: z.number().describe("All their times; `items` has the first 12"),
});

async function assertViewable(
	steamId: string,
	viewer: ReturnType<typeof viewerOf>
) {
	const profile = await loadProfileOwner(steamId);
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
	.get("/:steamId", validate("param", steamIdParam), async (c) => {
		const { steamId } = c.req.valid("param");
		return c.json(await getProfilePage(steamId, viewerOf(c)));
	})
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
	/** GET /profiles/:steamId/featured-stats → the hero's pinned stat tiles (#963). */
	.get(
		"/:steamId/featured-stats",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: featuredStatsViewSchema,
			summary:
				"A player's featured stats: up to 6 tiles (label, unit, live value) in the order they picked, or the default set when they picked none. A private profile has no tiles, except for its owner and staff; a stat hidden by a privacy setting is never answered.",
			tags: ["social"],
		}),
		validate("param", steamIdParam),
		async (c) => {
			const res = await featuredStatsFor(
				c.req.valid("param").steamId,
				viewerOf(c)
			);
			// A private profile answers per viewer: it keeps `private, no-store`.
			if (res.shared) {
				cacheFor(c, 60, { staleWhileRevalidate: 300 });
			}
			const body: FeaturedStatsView = res.body;
			return c.json(body);
		}
	)
	/** GET /profiles/:steamId/card → the Titan 3 ID card (#967). */
	.get(
		"/:steamId/card",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: memberCardResponseSchema,
			summary:
				"A player's Titan 3 ID card: their number (order of first Titan 3 activity since the launch on 13 Dec 2026: a sign-in on the site or launcher, or a game on a Titan server; never reused), finish (gold to #100, silver to #1000, steel after), name and role. number is null until the player's first activity (not numbered yet). firstPlayedAt is null then and on a private profile.",
			tags: ["social"],
		}),
		validate("param", steamIdParam),
		async (c) => {
			const body: MemberCardResponse = await memberCardOf(
				c.req.valid("param").steamId
			);
			cacheFor(c, 60, { staleWhileRevalidate: 300 });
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
	/**
	 * POST /profiles/:steamId/comments { content }: a post in the player's
	 * guestbook (#1552, was post_profile_comment.php).
	 */
	.post(
		"/:steamId/comments",
		describe({ status: 201 }),
		requireUser,
		rateLimit({ key: "social.profile_comment", max: 5, windowMs: 60_000 }),
		idempotent(),
		validate("param", steamIdParam),
		validate(
			"json",
			contentBodySchema(POST_MAX_LENGTH)
				.extend(replyOptionsSchema.shape)
				.extend(linkCardChoiceSchema.shape)
		),
		async (c) => {
			const { content, ...options } = c.req.valid("json");
			const { post, reward } = await addWallComment(
				actorOf(c),
				c.req.valid("param").steamId,
				content,
				options
			);
			// `comment` is what pages opened before the guestbook moved read.
			return c.json({ comment: post, post, reward }, 201);
		}
	)
	/** GET /profiles/:steamId/replies?cursor&limit — the Replies tab (#965). */
	.get(
		"/:steamId/replies",
		describe({
			response: profileRepliesPageSchema,
			summary:
				"A player's replies on other people's feed and guild posts, newest first, each with the post it answers (removed posts and guild-only posts of other guilds left out)",
		}),
		validate("param", steamIdParam),
		validate("query", cursorQuerySchema),
		async (c) => {
			const viewer = viewerOf(c);
			const profile = await assertViewable(
				c.req.valid("param").steamId,
				viewer
			);
			const { cursor, limit } = c.req.valid("query");
			return c.json(
				await listProfileReplies(profile.userId, viewer, cursor, limit)
			);
		}
	)
	/** GET /profiles/:steamId/trades: the Trades tab's Market part (#1374). */
	.get(
		"/:steamId/trades",
		describe({
			response: profileTradesSchema,
			summary:
				"A player's active Market listings and latest Market trades, with the id the Outpost lists take; hidden with a private inventory",
		}),
		validate("param", steamIdParam),
		async (c) => {
			const viewer = viewerOf(c);
			const profile = await assertViewable(
				c.req.valid("param").steamId,
				viewer
			);
			if (!canViewTrades(profile, viewer)) {
				throw forbidden("This player keeps their trades private.");
			}
			return c.json(await profileTrades(profile, viewer));
		}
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
			const viewer = viewerOf(c);
			const profile = await assertViewable(
				c.req.valid("param").steamId,
				viewer
			);
			return c.json(
				await listUserThreads(profile.userId, c.req.valid("query"), viewer)
			);
		}
	)
	/** GET /profiles/:steamId/analysis?range=day|week|month|all&timezone= (legacy Analysis tab). */
	.get(
		"/:steamId/analysis",
		validate("param", steamIdParam),
		validate("query", analysisQuerySchema),
		async (c) => {
			const { steamId } = c.req.valid("param");
			await assertViewable(steamId, viewerOf(c));
			const { range, timezone } = c.req.valid("query");
			return c.json(
				await profileAnalysis(steamId, range, new Date(), timezone)
			);
		}
	)
	/** GET /profiles/:steamId/missions: their best MvM times (#1443). */
	.get(
		"/:steamId/missions",
		describe({
			response: playerMissionTimesSchema,
			summary:
				"A player's best ranked time on each MvM mission and group (normal, x1000, extended upgrades), records first",
		}),
		validate("param", steamIdParam),
		async (c) => {
			const { steamId } = c.req.valid("param");
			await assertViewable(steamId, viewerOf(c));
			const body: PlayerMissionTimes = await playerMissionTimes(steamId);
			return c.json(body);
		}
	)
	/** GET /profiles/:steamId/missions/runs: the runs they finished (#2759). */
	.get(
		"/:steamId/missions/runs",
		describe({
			description:
				"The runs of /api/stats/leaderboards/missions/runs with this player in them, with the same choices. A private profile answers only its owner and moderators (403).",
			errors: [
				{ code: "VALIDATION_ERROR", status: 400 },
				{ code: "FORBIDDEN", status: 403 },
				{ code: "NOT_FOUND", status: 404 },
			],
			response: missionRunListResponse,
			summary: "The MvM runs one player finished",
		}),
		validate("param", steamIdParam),
		validate("query", missionRunsQuery.omit({ player: true })),
		async (c) => {
			const { steamId } = c.req.valid("param");
			await assertViewable(steamId, viewerOf(c));
			return c.json(
				await readMissionRuns({ ...c.req.valid("query"), player: steamId })
			);
		}
	)
	/** GET /profiles/:steamId/deathrun: their best Deathrun times (#4164). */
	.get(
		"/:steamId/deathrun",
		describe({
			description:
				"What /api/stats/leaderboards/deathrun has of this player, with the same choices. A private profile answers only its owner and moderators (403).",
			errors: [
				{ code: "VALIDATION_ERROR", status: 400 },
				{ code: "FORBIDDEN", status: 403 },
				{ code: "NOT_FOUND", status: 404 },
			],
			response: deathrunResponse,
			summary: "The best Deathrun times of one player",
		}),
		validate("param", steamIdParam),
		validate("query", deathrunQuery.omit({ player: true })),
		async (c) => {
			const { steamId } = c.req.valid("param");
			await assertViewable(steamId, viewerOf(c));
			return c.json(
				await readDeathrun({ ...c.req.valid("query"), player: steamId })
			);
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

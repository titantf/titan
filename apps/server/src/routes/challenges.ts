// Work package: challenges
//
// Challenges, sets, rewards and community challenges, law modules.
// Mounted at /api/challenges by ./index.ts (pre-wired).
//
// GET    /hub                               challenges hub for the signed-in user (load_challenges.php)
// POST   /sets/:id/accept                   accept or re-enable a set (accept_challenge.php, disable.php)
// POST   /sets/:id/disable                  disable a set, progress kept (disable_challenge.php)
// POST   /redeem { code }                   redeem an event code (challenges.php ?code=)
// GET    /leaderboards/challenge/:id        per-challenge progress of every player
// GET    /leaderboards/set/:id              per-set progress of every player (load_challenge_leaderboards.php)
// GET    /law-modules                       Titan LAW modules (law_modules.php)
// GET    /community                         current week + recent weeks
// GET    /community/weeks/:week             one week (for feed posts)
// /factory/**                              staff: Challenge Factory (./challenges/factory.ts)
//
// Mutations take an `Idempotency-Key` header (sent by the web api client).
import { LawModuleModel } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";
import { requireFlag } from "../lib/flags";
import type { AppContext, AppEnv } from "../lib/http";
import {
	cacheFor,
	currentProfile,
	HttpError,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { toPlainText } from "../lib/sanitize";
import {
	acceptSet,
	disableSet,
	redeemEventCode,
} from "../services/challenges/activation";
import {
	communityWeekByNumber,
	currentCommunityWeek,
	recentCommunityWeeks,
} from "../services/challenges/community";
import { buildHub } from "../services/challenges/hub";
import {
	challengeLeaderboard,
	LEADERBOARD_MAX_ROWS,
	setLeaderboard,
} from "../services/challenges/leaderboards";
import { factoryRoutes } from "./challenges/factory";

const TAGS = ["challenges"];
const idParam = z.object({ id: objectId });

function actorOf(c: AppContext) {
	const profile = currentProfile(c);
	return { steamId: profile.steamId, userId: profile.userId };
}

/**
 * The player routes answer 404 while the `challenges` flag is off. LAW
 * modules stay up (the contracts hub reads them) and so does the staff
 * Challenge Factory; stored sets and progress are untouched either way.
 */
const gate = requireFlag("challenges");

export const challengesRoutes = new Hono<AppEnv>()
	.get(
		"/hub",
		describe({ summary: "Challenges hub", tags: TAGS }),
		gate,
		requireUser,
		async (c) => {
			const profile = currentProfile(c);
			return c.json(await buildHub(profile.userId));
		}
	)
	.post(
		"/sets/:id/accept",
		describe({ summary: "Accept or re-enable a challenge set", tags: TAGS }),
		gate,
		requireUser,
		rateLimit({ key: "challenges.toggle", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const { id } = c.req.valid("param");
			return c.json(await acceptSet(actorOf(c), id));
		}
	)
	.post(
		"/sets/:id/disable",
		describe({
			summary: "Disable a challenge set (progress kept)",
			tags: TAGS,
		}),
		gate,
		requireUser,
		rateLimit({ key: "challenges.toggle", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const { id } = c.req.valid("param");
			return c.json(await disableSet(actorOf(c), id));
		}
	)
	.post(
		"/redeem",
		describe({ summary: "Redeem an event code", tags: TAGS }),
		gate,
		requireUser,
		rateLimit({ key: "challenges.redeem", max: 10, windowMs: 60_000 }),
		idempotent(),
		validate("json", z.object({ code: z.string().max(64) })),
		async (c) => {
			const { code } = c.req.valid("json");
			return c.json(await redeemEventCode(actorOf(c), code));
		}
	)
	.get(
		"/leaderboards/challenge/:id",
		describe({
			summary: `Per-challenge progress of every player (top ${LEADERBOARD_MAX_ROWS})`,
			tags: TAGS,
		}),
		gate,
		validate("param", idParam),
		async (c) => {
			const { id } = c.req.valid("param");
			const board = await challengeLeaderboard(id);
			cacheFor(c, 2, { staleWhileRevalidate: 0 });
			return c.json(board);
		}
	)
	.get(
		"/leaderboards/set/:id",
		describe({
			summary: `Per-set progress of every player (top ${LEADERBOARD_MAX_ROWS})`,
			tags: TAGS,
		}),
		gate,
		validate("param", idParam),
		async (c) => {
			const { id } = c.req.valid("param");
			const board = await setLeaderboard(id);
			cacheFor(c, 2, { staleWhileRevalidate: 0 });
			return c.json(board);
		}
	)
	.get("/law-modules", async (c) => {
		const modules = await LawModuleModel.find({}).sort({ code: 1 }).lean();
		cacheFor(c, 300);
		return c.json({
			items: modules.map((m) => ({
				code: m.code,
				description: toPlainText(m.description ?? ""),
				id: String(m._id),
				legacyId: typeof m.legacyId === "number" ? m.legacyId : null,
				special: toPlainText(m.special ?? ""),
			})),
		});
	})
	.get("/community", gate, async (c) => {
		const [current, recent] = await Promise.all([
			currentCommunityWeek(),
			recentCommunityWeeks(),
		]);
		return c.json({ current, recent });
	})
	.get(
		"/community/weeks/:week",
		gate,
		validate(
			"param",
			z.object({ week: z.coerce.number().int().min(0).max(100_000) })
		),
		async (c) => {
			const { week } = c.req.valid("param");
			const view = await communityWeekByNumber(week);
			if (!view) {
				throw new HttpError(404, "NOT_FOUND", "Week not found");
			}
			return c.json(view);
		}
	)
	.route("/factory", factoryRoutes);

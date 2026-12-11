// Work package: challenges — Challenge Factory (staff tooling, challenge_factory.php).
//
// GET    /factory                           staff: form options
// GET    /factory/items?q=                  staff: reward item search
// POST   /factory/sets                      staff: create a challenge pack
// POST   /factory/challenges                staff: create a challenge
// PATCH  /factory/sets/:id { enabled }      root: enable / disable a pack
import { hasRole } from "@hype/auth";
import { Hono } from "hono";
import { z } from "zod";
import type { AppContext, AppEnv } from "../../lib/http";
import {
	currentUser,
	objectId,
	rateLimit,
	requireRole,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import type { Staff } from "../../services/challenges/factory";
import {
	createChallenge,
	createChallengeSet,
	factoryOptions,
	searchRewardItems,
	setChallengeSetEnabled,
} from "../../services/challenges/factory";

const TAGS = ["challenges"];
const idParam = z.object({ id: objectId });

const rewardsSchema = z
	.array(
		z.object({
			itemId: objectId,
			quantity: z.number().int().min(1).max(1_000_000),
		})
	)
	.max(25)
	.default([]);

const optionalDate = z
	.union([z.iso.datetime({ offset: true }), z.literal(""), z.null()])
	.optional()
	.transform((v) => (v ? new Date(v) : null));

const createSetSchema = z.object({
	categoryId: objectId,
	code: z.string().trim().max(64).default(""),
	description: z.string().trim().max(2000).default(""),
	expiresAt: optionalDate,
	name: z.string().trim().min(1).max(120),
	requirementSetIds: z.array(objectId).max(20).default([]),
	/** 0 = all, -1 = no set reward, N = any N. */
	rewardRequirement: z.number().int().min(-1).max(1000).default(0),
	rewards: rewardsSchema,
	unlockAt: optionalDate,
	/** 0 = unlimited. */
	uses: z.number().int().min(0).max(1_000_000).default(0),
});

const createChallengeSchema = z.object({
	description: z.string().trim().max(2000).default(""),
	lawModuleId: objectId,
	map: z.string().trim().max(200).default(""),
	name: z.string().trim().min(1).max(120),
	parameters: z.string().trim().max(500).default(""),
	points: z.number().int().min(1).max(1_000_000_000),
	rewards: rewardsSchema,
	setId: objectId,
	unlockAt: optionalDate,
});

function staffOf(c: AppContext): Staff {
	const user = currentUser(c);
	const profile = c.get("profile");
	return {
		isRoot: hasRole(user.role, "root"),
		name: profile?.name || user.name,
		steamId:
			profile?.steamId ?? (user.steamId as string | undefined | null) ?? null,
		userId: user.id,
	};
}

export const factoryRoutes = new Hono<AppEnv>()
	.use(requireRole("mod"))
	.get("/", async (c) => c.json(await factoryOptions(staffOf(c))))
	.get(
		"/items",
		validate("query", z.object({ q: z.string().max(100).default("") })),
		async (c) => {
			const { q } = c.req.valid("query");
			return c.json({
				items: await searchRewardItems(q, { isRoot: staffOf(c).isRoot }),
			});
		}
	)
	.post(
		"/sets",
		describe({ status: 201, summary: "Create a challenge pack", tags: TAGS }),
		rateLimit({ key: "challenges.factory", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("json", createSetSchema),
		async (c) => {
			const body = c.req.valid("json");
			const set = await createChallengeSet(staffOf(c), {
				...body,
				expiresAt: body.expiresAt ?? null,
				unlockAt: body.unlockAt ?? null,
			});
			return c.json({ set }, 201);
		}
	)
	.post(
		"/challenges",
		describe({ status: 201, summary: "Create a challenge", tags: TAGS }),
		rateLimit({ key: "challenges.factory", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("json", createChallengeSchema),
		async (c) => {
			const body = c.req.valid("json");
			const challenge = await createChallenge(staffOf(c), {
				...body,
				unlockAt: body.unlockAt ?? null,
			});
			return c.json({ challenge }, 201);
		}
	)
	.patch(
		"/sets/:id",
		describe({ summary: "Enable or disable a challenge pack", tags: TAGS }),
		requireRole("root"),
		idempotent(),
		validate("param", idParam),
		validate("json", z.object({ enabled: z.boolean() })),
		async (c) => {
			const { id } = c.req.valid("param");
			const { enabled } = c.req.valid("json");
			return c.json({
				set: await setChallengeSetEnabled(id, enabled, staffOf(c)),
			});
		}
	);

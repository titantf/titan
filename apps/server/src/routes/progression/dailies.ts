// Work package: progression — daily tasks (legacy collect_daily*.php + Daily Tasks modal).
import type {
	DailiesState,
	DailyClaimResponse,
} from "@hype/contracts/progression";
import { ProfileModel } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	currentUser,
	HttpError,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import type { DailyProfileLike } from "../../services/progression/dailies";
import {
	claimDailyTask,
	DAILY_TASK_DEFS,
	DAILY_TASKS,
	dailyStatus,
	STREAK_MAX_DAY,
	streakPearls,
} from "../../services/progression/dailies";

const TAGS = ["progression"];

/** Weekly playtime reward tiers (claimed in-game; reset every Monday). */
const WEEKLY_TIERS = [
	{ hours: 5, key: "h5" },
	{ hours: 15, key: "h15" },
	{ hours: 30, key: "h30" },
] as const;

interface DailyProfile extends DailyProfileLike {
	weekly?: Partial<Record<"h5" | "h15" | "h30", number>> | null;
}

/** Typed against the client contract so the server cannot drift from it. */
async function loadState(userId: string): Promise<DailiesState> {
	const profile = await ProfileModel.findOne(
		{ userId },
		{ activityStreak: 1, daily: 1, gems: 1, weekly: 1 }
	).lean<DailyProfile & { gems?: number }>();
	if (!profile) {
		throw new HttpError(404, "PROFILE_NOT_FOUND", "Profile not found");
	}
	const streak = profile.activityStreak ?? 0;
	return {
		gems: profile.gems ?? 0,
		streak: {
			day: streak,
			maxDay: STREAK_MAX_DAY,
			pearls: streakPearls(streak),
		},
		tasks: dailyStatus(profile).map((s) => ({
			...s,
			...DAILY_TASK_DEFS[s.key],
		})),
		weekly: WEEKLY_TIERS.map((tier) => ({
			claimed: (profile.weekly?.[tier.key] ?? 0) !== 0,
			hours: tier.hours,
			key: tier.key,
		})),
	};
}

export const dailiesRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({ summary: "Daily tasks, streak and weekly flags", tags: TAGS }),
		requireUser,
		async (c) => c.json(await loadState(currentUser(c).id))
	)
	.post(
		"/:task/claim",
		describe({
			summary: "Claim a daily task reward (gems; 24h cooldown per task)",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "progression.daily", max: 20, windowMs: 60_000 }),
		idempotent(),
		validate("param", z.object({ task: z.enum(DAILY_TASKS) })),
		async (c) => {
			const user = currentUser(c);
			const { task } = c.req.valid("param");
			const result = await claimDailyTask(user.id, task);
			const body: DailyClaimResponse = {
				...result,
				state: await loadState(user.id),
			};
			return c.json(body);
		}
	);

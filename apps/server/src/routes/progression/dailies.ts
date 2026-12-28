// Work package: progression — daily tasks (legacy collect_daily*.php + Daily Tasks modal).
import type {
	DailiesState,
	DailyClaimResponse,
	SteamGroupStatus,
	WeeklyClaimResponse,
} from "@hype/contracts/progression";
import { utcWeekResetsAt } from "@hype/contracts/utc-day";
import { ProfileModel } from "@hype/db";
import { WEEKLY_REWARD_TIERS } from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	HttpError,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { steamGroupState } from "../../services/commerce/steam-group";
import { quoteOfTheDay } from "../../services/daily-quotes/daily-quotes";
import { battleStreakOf } from "../../services/game/players-chat/battle-streak";
import { secondsSince } from "../../services/game/players-chat/playtime";
import { hoursOf } from "../../services/game/players-chat/util";
import {
	claimWeeklyOnSite,
	isTierClaimed,
} from "../../services/game/players-chat/weekly-claim";
import {
	claimDailyTask,
	DAILY_TASK_DEFS,
	DAILY_TASKS,
	type DailyProfileLike,
	dailyStatus,
	STREAK_MAX_DAY,
	streakPearls,
} from "../../services/progression/dailies";

const TAGS = ["progression"];

interface DailyProfile extends DailyProfileLike {
	/** Weekly playtime claim flags (`flag` of WEEKLY_REWARD_TIERS). */
	weekly?: Partial<
		Record<(typeof WEEKLY_REWARD_TIERS)[number]["flag"], number>
	> | null;
}

/** The items of one weekly tier as the client shows them. */
const rewardItems = (
	items: readonly { name: string; quality: string; qty: number }[]
) =>
	items.map((item) => ({
		name: item.name,
		quality: item.quality,
		qty: item.qty,
	}));

const weeklyTierSchema = z.object({
	claimable: z.boolean(),
	claimed: z.boolean(),
	hours: z.number(),
	items: z.array(
		z.object({ name: z.string(), quality: z.string(), qty: z.number() })
	),
	key: z.string(),
	reward: z.string(),
});

const weeklyClaimSchema = z.object({
	granted: weeklyTierSchema,
	weekly: z.array(weeklyTierSchema),
	weeklyHours: z.number(),
});

const steamGroupSchema = z.object({
	state: z.enum(["member", "not-member", "private", "unavailable"]),
});

const WEEKLY_TIER_KEYS = WEEKLY_REWARD_TIERS.map((t) => t.key);

/** Typed against the client contract so the server cannot drift from it. */
async function loadState(userId: string): Promise<DailiesState> {
	const profile = await ProfileModel.findOne(
		{ userId },
		{
			activityStreak: 1,
			daily: 1,
			gems: 1,
			plusUntil: 1,
			steamId: 1,
			weekly: 1,
		}
	).lean<DailyProfile & { gems?: number; steamId?: string }>();
	if (!profile) {
		throw new HttpError(404, "PROFILE_NOT_FOUND", "Profile not found");
	}
	const now = new Date();
	const weekSeconds = profile.steamId
		? await secondsSince(profile.steamId, now, 7)
		: 0;
	const battleStreak = profile.steamId
		? await battleStreakOf(profile.steamId, now)
		: undefined;
	const streak = profile.activityStreak ?? 0;
	return {
		battleStreak,
		gems: profile.gems ?? 0,
		quote: await quoteOfTheDay(),
		streak: {
			day: streak,
			maxDay: STREAK_MAX_DAY,
			pearls: streakPearls(streak),
		},
		tasks: dailyStatus(profile).map((s) => ({
			...s,
			...DAILY_TASK_DEFS[s.key],
			// What it pays this player (Titan+ gets more for the Steam group).
			gems: DAILY_TASK_DEFS[s.key].gems === null ? null : s.gems,
		})),
		// Granted in game when reached, or claimed here (#1206); reset every Monday.
		weekly: WEEKLY_REWARD_TIERS.map((tier) => {
			const claimed = isTierClaimed(profile.weekly?.[tier.flag], now);
			return {
				claimable: !claimed && weekSeconds >= tier.hours * 3600,
				claimed,
				hours: tier.hours,
				items: rewardItems(tier.items),
				key: tier.key,
				reward: tier.label,
			};
		}),
		weeklyHours: hoursOf(weekSeconds),
		weeklyResetsAt: utcWeekResetsAt(now).toISOString(),
	};
}

export const dailiesRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({ summary: "Daily tasks, streak and weekly flags", tags: TAGS }),
		requireUser,
		async (c) => c.json(await loadState(currentUser(c).id))
	)
	// Apart from the state above, so the page never waits for Steam.
	.get(
		"/steam-group",
		describe({
			response: steamGroupSchema,
			summary: "Whether the viewer is in our Steam group (cached)",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "progression.steam-group", max: 10, windowMs: 60_000 }),
		async (c) => {
			const profile = await ProfileModel.findOne(
				{ userId: currentUser(c).id },
				{ steamId: 1 }
			).lean<{ steamId?: string }>();
			const body: SteamGroupStatus = {
				state: await steamGroupState(profile?.steamId),
			};
			return c.json(body);
		}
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
	)
	.post(
		"/weekly/:tier/claim",
		describe({
			response: weeklyClaimSchema,
			summary:
				"Claim a weekly playtime reward the in-game hours reached (once per tier per week, shared with the in-game grant)",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "progression.weekly", max: 10, windowMs: 60_000 }),
		idempotent(),
		validate("param", z.object({ tier: z.enum(WEEKLY_TIER_KEYS) })),
		async (c) => {
			const user = currentUser(c);
			const { tier } = c.req.valid("param");
			await claimWeeklyOnSite(user.id, tier);
			const { weekly, weeklyHours } = await loadState(user.id);
			const granted = weekly.find((w) => w.key === tier);
			if (!granted) {
				throw new HttpError(500, "WEEKLY_TIER_MISSING", "Tier not found");
			}
			const body: WeeklyClaimResponse = { granted, weekly, weeklyHours };
			return c.json(body);
		}
	);

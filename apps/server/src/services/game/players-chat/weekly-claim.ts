// Weekly playtime rewards (10/25/50 h, WEEKLY_REWARD_TIERS): one claim path
// for the game and for titan.tf (#1206). Only in-game time counts (the
// `GamePlaytimeDay` buckets of the `playtime` counters). The claim record is
// `Profile.weekly.h5|h15|h30`: 0 when open, else the week it was granted in
// (`weekStamp`, so player + week + tier is one key). It is set atomically
// inside the caller's transaction, so a tier pays once per week whichever
// side gets there first, and the Monday reset only reopens earlier weeks
// (re-running it mid-week reopens nothing):
// - in game, the `playtime` flush that crosses a tier grants it at once (the
//   plugin panel, plus a website notification for the site and launcher);
// - on titan.tf, a tier the in-game hours already reach but that was never
//   granted (e.g. after the Monday reset) is claimed with the Claim button.
import {
	GamePlaytimeDayModel,
	GamePresenceModel,
	mongoose,
	NotificationModel,
	ProfileModel,
} from "@hype/db";
import { WEEKLY_REWARD_TIERS } from "@hype/game-contract";

import { Failures } from "../../../lib/failures";
import { notify } from "../../core/notifications";
import type { EventCtx } from "../core/registry";
import { runSiteAction } from "../core/site-ctx";
import { DAY_MS, daysBefore, hoursOf, utcDay } from "./util";

export type WeeklyTier = (typeof WEEKLY_REWARD_TIERS)[number];
export type WeeklyTierKey = WeeklyTier["key"];

/** Where the weekly rewards are shown and claimed on titan.tf. */
export const WEEKLY_HREF = "/dailies";

/** Flag values of a tier not granted yet this week (null matches missing). */
const OPEN = [0, false, null];

/** The week `now` is in: the UTC day number of its Monday (always > 1). */
export const weekStamp = (now: Date): number =>
	Math.floor(now.getTime() / DAY_MS) - ((now.getUTCDay() + 6) % 7);

/**
 * Is a tier claimed in the week of `now`? A Sunday event saved after the
 * Monday reset leaves last week's stamp: that tier is open. The legacy flags
 * (1 or true) have no week and stay claimed until the reset.
 */
export function isTierClaimed(flag: unknown, now: Date): boolean {
	const stamp = Number(flag ?? 0);
	return stamp !== 0 && !(stamp > 1 && stamp < weekStamp(now));
}

/**
 * The Monday reset: reopen every tier granted before the week of `now`
 * (legacy flags are 1 or true). Tiers granted this week stay, so a late or
 * repeated run never pays a tier twice. Returns the flags reopened.
 */
export async function resetWeeklyFlags(now = new Date()): Promise<number> {
	const week = weekStamp(now);
	const results = await Promise.all(
		WEEKLY_REWARD_TIERS.map(({ flag }) =>
			ProfileModel.updateMany(
				{
					$or: [
						{ [`weekly.${flag}`]: true },
						{ [`weekly.${flag}`]: { $gt: 0, $lt: week } },
					],
				},
				{ $set: { [`weekly.${flag}`]: 0 } }
			)
		)
	);
	return results.reduce((sum, r) => sum + r.modifiedCount, 0);
}

/** The tiers in-game weekly seconds reach. */
export const earnedTiers = (weeklySeconds: number): WeeklyTier[] =>
	WEEKLY_REWARD_TIERS.filter((t) => weeklySeconds >= t.hours * 3600);

/** In-game seconds of the last 7 UTC days (today included), in `session`. */
export async function weekSecondsIn(
	steamId: string,
	now: Date,
	session: EventCtx["session"]
): Promise<number> {
	const rows = await GamePlaytimeDayModel.find(
		{ day: { $gte: daysBefore(now, 6) }, steamId },
		{ total: 1 },
		{ session }
	).lean<{ total?: number }[]>();
	return rows.reduce((sum, r) => sum + (r.total ?? 0), 0);
}

/** Is the player in a live session on the server that raised the event? */
async function liveInGame(ctx: EventCtx, steamId: string): Promise<boolean> {
	if (ctx.origin === "site") {
		return false;
	}
	const open = await GamePresenceModel.exists({
		endedAt: null,
		serverId: ctx.server._id,
		steamId,
	}).session(ctx.session);
	return open !== null;
}

/**
 * Flip the tier's flag and grant it. False when it was already claimed this
 * week (in game or on the site): only the transaction that flips the flag pays.
 */
async function claimTier(
	ctx: EventCtx,
	steamId: string,
	tier: WeeklyTier
): Promise<boolean> {
	const flag = `weekly.${tier.flag}`;
	const week = weekStamp(ctx.receivedAt);
	// The same rule as `isTierClaimed`, as a filter.
	const flipped = await ProfileModel.updateOne(
		{
			$or: [{ [flag]: { $in: OPEN } }, { [flag]: { $gt: 1, $lt: week } }],
			userId: ctx.userId,
		},
		{ $set: { [flag]: week } },
		{ session: ctx.session }
	);
	if (flipped.modifiedCount !== 1) {
		return false;
	}
	const userId = ctx.userId as NonNullable<EventCtx["userId"]>;
	await ctx.rewards.grant(
		userId,
		tier.items.map((i) => ({ itemRef: i.itemRef, kind: "item", qty: i.qty })),
		{
			earned: { kind: "weekly-playtime", numbers: [tier.hours] },
			reason: `weekly-${tier.hours}h`,
		}
	);
	// The plugin shows `label` in its panel and announces each of `items`
	// (dropped for site claims: the site answers with the result).
	ctx.notice(steamId, "players.weeklyReward", {
		hours: tier.hours,
		items: tier.items.map(({ name, quality, qty }) => ({ name, quality, qty })),
		label: tier.label,
		tier: tier.key,
	});
	// Granted live in game: the found-items entry is written seen in game, so
	// the site and launcher get this notification instead. A grant settled
	// after the player left already gets the found-items notification.
	if (await liveInGame(ctx, steamId)) {
		await notify(
			{
				category: "items",
				href: WEEKLY_HREF,
				message: `${tier.label} for playing ${tier.hours} hours in 7 days. It is in your inventory.`,
				payload: { tier: tier.key },
				recipientId: userId,
				title: "Weekly playtime reward",
				type: "progression.weeklyReward",
			},
			ctx.session
		);
	}
	return true;
}

/**
 * Claim every tier `weeklySeconds` reaches that is not claimed yet this week,
 * in order, inside the event transaction. Returns the tiers granted now.
 */
export async function claimEarnedTiers(
	ctx: EventCtx,
	steamId: string,
	weeklySeconds: number
): Promise<WeeklyTier[]> {
	const granted: WeeklyTier[] = [];
	const earned = earnedTiers(weeklySeconds);
	if (earned.length === 0) {
		return granted;
	}
	// Most reports come after the tiers were claimed. A tier granted this week
	// stays so until the next one, so the profile the event came with can say it.
	// Anything else (open, last week, a flag without a week) is read here.
	const week = weekStamp(ctx.receivedAt);
	if (earned.every(({ flag }) => Number(ctx.profile?.weekly?.[flag]) >= week)) {
		return granted;
	}
	const profile = await ProfileModel.findOne(
		{ userId: ctx.userId },
		{ weekly: 1 },
		{ session: ctx.session }
	).lean<{ weekly?: Partial<Record<WeeklyTier["flag"], unknown>> }>();
	const open = earned.filter(
		({ flag }) => !isTierClaimed(profile?.weekly?.[flag], ctx.receivedAt)
	);
	for (const tier of open) {
		// biome-ignore lint/performance/noAwaitInLoops: tiers are claimed in order in one transaction
		if (await claimTier(ctx, steamId, tier)) {
			granted.push(tier);
		}
	}
	return granted;
}

/**
 * Claim one tier on titan.tf for the signed-in player. 409 NOT_EARNED when the
 * in-game hours of the last 7 days do not reach it, 409 ALREADY_CLAIMED when
 * it was granted this week (in game or here), 404 without a game profile.
 */
export async function claimWeeklyOnSite(
	userId: string,
	key: WeeklyTierKey,
	now = new Date()
): Promise<WeeklyTier> {
	const tier = WEEKLY_REWARD_TIERS.find((t) => t.key === key);
	if (!tier) {
		throw new Error(`Unknown weekly tier ${key}`);
	}
	return await runSiteAction(
		{
			ledgerRef: {
				id: new mongoose.Types.ObjectId(userId),
				type: "User",
			},
			now,
			type: "site.progression.weeklyClaim",
			userId,
		},
		async (ctx) => {
			const steamId = ctx.steamId as string;
			const seconds = await weekSecondsIn(steamId, now, ctx.session);
			if (seconds < tier.hours * 3600) {
				ctx.reject(
					"NOT_EARNED",
					`Play ${tier.hours} hours on Titan servers within 7 days to unlock this reward.`
				);
			}
			if (!(await claimTier(ctx, steamId, tier))) {
				ctx.reject("ALREADY_CLAIMED", "You already got this reward this week.");
			}
			return tier;
		}
	);
}

/** Notification type of "a tier is ready to claim on titan.tf". */
const READY_TYPE = "progression.weeklyReady";

interface WeekSeconds {
	_id: string;
	seconds: number;
}

interface WeeklyProfile {
	steamId: string;
	userId?: mongoose.Types.ObjectId;
	weekly?: Record<string, unknown> | null;
}

/**
 * After the Monday reset: tell every player whose in-game hours of the last 7
 * days already reach a tier that it is ready to claim on titan.tf (site,
 * launcher and push), once per player and week. A notification that fails does
 * not hold up the players after it. Returns the players notified.
 */
export async function notifyClaimableTiers(now = new Date()): Promise<number> {
	const first = WEEKLY_REWARD_TIERS[0].hours * 3600;
	const rows = await GamePlaytimeDayModel.aggregate<WeekSeconds>([
		{ $match: { day: { $gte: daysBefore(now, 6) } } },
		{ $group: { _id: "$steamId", seconds: { $sum: "$total" } } },
		{ $match: { seconds: { $gte: first } } },
	]);
	if (rows.length === 0) {
		return 0;
	}
	const seconds = new Map(rows.map((r) => [r._id, r.seconds]));
	const profiles = await ProfileModel.find(
		{ steamId: { $in: [...seconds.keys()] } },
		{ steamId: 1, userId: 1, weekly: 1 }
	).lean<WeeklyProfile[]>();
	// The Monday of this week, e.g. "2026-12-21".
	const week = utcDay(new Date(weekStamp(now) * DAY_MS));
	// A profile with no account cannot be told (and an undefined id in $in
	// fails the strict filter type).
	const userIds = profiles.flatMap((p) => (p.userId ? [p.userId] : []));
	const toldRows = await NotificationModel.find(
		{
			"payload.week": week,
			recipientId: { $in: userIds },
			type: READY_TYPE,
		},
		{ recipientId: 1 }
	).lean<{ recipientId: mongoose.Types.ObjectId }[]>();
	const told = new Set(toldRows.map((n) => String(n.recipientId)));
	const failures = new Failures();
	let notified = 0;
	for (const profile of profiles) {
		const total = seconds.get(profile.steamId) ?? 0;
		const open = earnedTiers(total).filter(
			(t) => !isTierClaimed(profile.weekly?.[t.flag], now)
		);
		const recipientId = profile.userId;
		if (!recipientId || open.length === 0 || told.has(String(recipientId))) {
			continue;
		}
		const ready =
			open.length === 1 ? "1 reward is" : `${open.length} rewards are`;
		// biome-ignore lint/performance/noAwaitInLoops: one notification per player, in order
		const sent = await failures.run(
			{ action: "weekly_reward.notice_failed", userId: String(recipientId) },
			async () => {
				await notify({
					category: "items",
					href: WEEKLY_HREF,
					message: `You played ${hoursOf(total)} hours on Titan servers in the last 7 days: ${ready} ready to claim on titan.tf.`,
					payload: { tiers: open.map((t) => t.key), week },
					recipientId,
					title: "Weekly playtime reward ready",
					type: READY_TYPE,
				});
				return true;
			}
		);
		notified += sent ? 1 : 0;
	}
	failures.throwIfAny("players were not told that a weekly reward is ready");
	return notified;
}

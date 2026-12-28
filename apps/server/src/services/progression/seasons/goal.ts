// The season's community goal (#532): one goal per season on the season clock,
// counted from the season stats the game servers already write
// (`season_players`), so there is no counter of its own to drift.
//
// The `season-goal` job runs this:
//  1. The goal is made once per season, from the season before it. Without one
//     (Season 1) it is made from the season's own first days. Amounts that
//     staff set ahead of time (#534, ./plan-admin.ts) win, from the first run.
//  2. Every milestone the meter passes is stamped once. The 60% one starts the
//     server-wide XP boost in the same transaction, through the community
//     contract's bonus (../../challenges/community-bonus.ts).
//  3. Every player who qualifies gets the chest of every reached milestone
//     once, also when they qualify later in the season.
// A season's last run is after it is frozen, when its stats stop changing.
//
// Bounded and safe to retry: at most one chest per player and milestone (four a
// season), guarded by the unique index of `season_goal_rewards`. Accounts left
// out of the seasons do not count and are not paid; banned and deleted ones are
// not paid. A player whose chest fails is passed over (#4065): everybody else is
// paid, and the goal stays open until the next run has paid them too.
import type { ItemSource } from "@hype/contracts/item-source";
import {
	SEASON_GOAL_BOOST,
	SEASON_GOAL_MILESTONES,
	SEASON_GOAL_PACE_DAYS,
	SEASON_GOAL_TRACKS,
	SEASON_QUALIFY_HOURS,
	type SeasonGoalAmounts,
	seasonGoalAmounts,
	seasonGoalPercent,
} from "@hype/contracts/season-goal";
import {
	type mongoose,
	SeasonGoalModel,
	SeasonGoalRewardModel,
	SeasonPlayerModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { Failures } from "../../../lib/failures";
import { logEvent } from "../../../lib/request-log";
import { startCommunityBonus } from "../../challenges/community-bonus";
import { chestItems } from "../../challenges/community-chests";
import { itemRefs, recordFound } from "../../inventory/found";
import { grantItemToMany } from "../../inventory/items";
import { clearCache } from "../../stats/cache";
import type { SeasonWindow } from "./clock";
import { seasonExcludedIds, withoutExcluded } from "./excluded";
import { seasonPlan } from "./plan-store";
import { skipsOf } from "./rewards";
import { seasonAtTime, seasonByNumber } from "./seasons";

type Id = mongoose.Types.ObjectId;

const DAY_MS = 86_400_000;
const HOUR_SECONDS = 3600;
/** Players paid in one transaction. */
const BATCH = 50;

export interface StoredSeasonGoal {
	_id: Id;
	goals: SeasonGoalAmounts;
	reached: { at: Date; percent: number }[];
	season: number;
}

interface Player {
	steamId: string;
	userId: Id;
}

/* --------------------------------- counting ------------------------------- */

/** A track's amount of one `season_players` row, for an aggregation. */
export const trackSum = (stats: readonly string[]) => ({
	$add: stats.map((key) => ({ $ifNull: [`$stats.${key}`, 0] })),
});

/** What every player together did on each track this season. */
export async function seasonGoalTotals(
	season: number,
	excluded: Id[]
): Promise<SeasonGoalAmounts> {
	const [sums] = await SeasonPlayerModel.aggregate<SeasonGoalAmounts>([
		{ $match: { season, ...withoutExcluded(excluded) } },
		{
			$group: {
				_id: null,
				...Object.fromEntries(
					SEASON_GOAL_TRACKS.map((t) => [t.id, { $sum: trackSum(t.stats) }])
				),
			},
		},
	]);
	return {
		healing: sums?.healing ?? 0,
		kills: sums?.kills ?? 0,
		rounds: sums?.rounds ?? 0,
	};
}

/* --------------------------------- the goal ------------------------------- */

const daysOf = (from: Date, to: Date) =>
	(to.getTime() - from.getTime()) / DAY_MS;

/**
 * The amounts of a new goal, or null while it is too early: the season before
 * is not frozen yet, or there is none and this one is only days old.
 */
async function planGoal(
	season: SeasonWindow,
	now: Date,
	excluded: Id[]
): Promise<SeasonGoalAmounts | null> {
	const length = daysOf(season.startsAt, season.endsAt);
	const before = await seasonByNumber(season.number - 1);
	if (before) {
		return before.status === "frozen"
			? seasonGoalAmounts(
					await seasonGoalTotals(before.number, excluded),
					daysOf(before.startsAt, before.endsAt),
					length
				)
			: null;
	}
	const days = daysOf(season.startsAt, now);
	return days >= SEASON_GOAL_PACE_DAYS
		? seasonGoalAmounts(
				await seasonGoalTotals(season.number, excluded),
				days,
				length
			)
		: null;
}

/** Make the goal of the running season once. True when this run made it. */
async function openGoal(now: Date, excluded: Id[]): Promise<boolean> {
	const season = await seasonAtTime(now);
	if (!season || (await SeasonGoalModel.exists({ season: season.number }))) {
		return false;
	}
	const plan = await seasonPlan(season.number);
	const goals = plan?.goals ?? (await planGoal(season, now, excluded));
	if (!goals) {
		return false;
	}
	try {
		await SeasonGoalModel.create({ goals, season: season.number });
		return true;
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return false;
		}
		throw error;
	}
}

/* -------------------------------- milestones ------------------------------ */

/** Stamp a milestone once, and start the boost with it. */
async function reachMilestone(
	goal: StoredSeasonGoal,
	percent: number,
	boost: boolean,
	now: Date
): Promise<void> {
	await withTransaction(async (session) => {
		const claimed = await SeasonGoalModel.updateOne(
			{ _id: goal._id, "reached.percent": { $ne: percent } },
			{ $push: { reached: { at: now, percent } } },
			{ session }
		);
		if (boost && claimed.modifiedCount > 0) {
			await startCommunityBonus(
				{ _id: goal._id, bonus: SEASON_GOAL_BOOST },
				now,
				session,
				`Our players reached ${percent}% of the Season ${goal.season} community goal together.`
			);
		}
	});
}

/** Enough time played this season, and something added to any track. */
const QUALIFIED = {
	$or: SEASON_GOAL_TRACKS.flatMap((t) =>
		t.stats.map((key) => ({ [`stats.${key}`]: { $gt: 0 } }))
	),
	"stats.timePlayed": { $gte: SEASON_QUALIFY_HOURS * HOUR_SECONDS },
};

/** Everyone who can be paid now. */
async function qualified(
	season: number,
	excluded: Id[],
	now: Date
): Promise<Player[]> {
	const players = await SeasonPlayerModel.find(
		{ season, ...withoutExcluded(excluded), ...QUALIFIED },
		{ _id: 0, steamId: 1, userId: 1 }
	)
		.sort({ _id: 1 })
		.lean<Player[]>();
	const skips = await skipsOf(players, now);
	return players.filter((p) => !skips.has(String(p.userId)));
}

interface ChestMilestone {
	itemId: Id;
	percent: number;
	reward: string;
}

/** The chest milestones that are reached; throws when a chest item is missing. */
async function chestsOf(
	reached: ReadonlySet<number>
): Promise<ChestMilestone[]> {
	const due = SEASON_GOAL_MILESTONES.flatMap(({ chest, percent, reward }) =>
		chest && reached.has(percent) ? [{ chest, percent, reward }] : []
	);
	const items = await chestItems([
		{ chests: due.map(({ chest }) => ({ count: 1, tier: chest })), gems: 0 },
	]);
	return due.flatMap(({ chest, percent, reward }) => {
		const itemId = items.get(chest);
		return itemId ? [{ itemId, percent, reward }] : [];
	});
}

/** Pay one milestone to these players, all in one transaction. */
async function payTogether(
	goal: StoredSeasonGoal,
	{ itemId, percent, reward }: ChestMilestone,
	players: Player[],
	now: Date
): Promise<void> {
	const { season } = goal;
	const earned: ItemSource = {
		kind: "season",
		name: `the Season ${season} community goal`,
	};
	await withTransaction(async (session) => {
		await SeasonGoalRewardModel.insertMany(
			players.map(({ userId }) => ({ percent, season, userId })),
			{ session }
		);
		const ids = await grantItemToMany(players, itemId, session, {
			activity: "season",
			earned,
			// Everyone who helped gets one: on the drops feed, but no chat lines.
			news: false,
			origin: "reward",
			ref: { id: goal._id, type: "SeasonGoal" },
		});
		const refs = itemRefs(ids, itemId);
		await recordFound(
			{
				earned,
				method: "reward",
				notice: () => ({
					message: `Everyone together reached ${percent}% of the Season ${season} community goal. You helped: here is your ${reward}.`,
					payload: { percent, season },
					title: `Season ${season} community goal: ${percent}%`,
					type: "season.goal",
				}),
				recipients: players.map(({ steamId, userId }, i) => {
					const ref = refs[i];
					return { refs: ref ? [ref] : [], steamId, userId };
				}),
			},
			session,
			now
		);
	});
}

/** Pay one player of a batch that failed. 0 when another run paid them. */
async function payAlone(
	goal: StoredSeasonGoal,
	chest: ChestMilestone,
	player: Player,
	now: Date
): Promise<number> {
	try {
		await payTogether(goal, chest, [player], now);
		return 1;
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return 0;
		}
		throw error;
	}
}

/** Pay a batch; when it fails, each player alone, so that one cannot hold back the rest. */
async function payBatch(
	goal: StoredSeasonGoal,
	chest: ChestMilestone,
	players: Player[],
	now: Date,
	{ failures, signal }: { failures: Failures; signal?: AbortSignal }
): Promise<number> {
	const { percent } = chest;
	const { season } = goal;
	try {
		await payTogether(goal, chest, players, now);
		return players.length;
	} catch (error) {
		logEvent(
			"warn",
			{ action: "seasons.goal_batch_failed", percent, season },
			error
		);
	}
	let paid = 0;
	for (const player of players) {
		signal?.throwIfAborted();
		const userId = String(player.userId);
		// biome-ignore lint/performance/noAwaitInLoops: one bounded transaction at a time
		const one = await failures.run(
			{ action: "seasons.goal_reward_failed", percent, season, userId },
			() => payAlone(goal, chest, player, now)
		);
		paid += one ?? 0;
	}
	return paid;
}

/** Pay every reached chest milestone to every qualified player who lacks it. */
async function payGoal(
	goal: StoredSeasonGoal,
	reached: ReadonlySet<number>,
	excluded: Id[],
	now: Date,
	signal?: AbortSignal
): Promise<number> {
	const chests = await chestsOf(reached);
	if (chests.length === 0) {
		return 0;
	}
	const [players, rows] = await Promise.all([
		qualified(goal.season, excluded, now),
		SeasonGoalRewardModel.find(
			{ season: goal.season },
			{ _id: 0, percent: 1, userId: 1 }
		).lean<{ percent: number; userId: Id }[]>(),
	]);
	const done = new Set(rows.map((r) => `${r.percent}:${r.userId}`));
	const failures = new Failures();
	let paid = 0;
	for (const chest of chests) {
		const open = players.filter(
			(p) => !done.has(`${chest.percent}:${p.userId}`)
		);
		for (let i = 0; i < open.length; i += BATCH) {
			signal?.throwIfAborted();
			// biome-ignore lint/performance/noAwaitInLoops: one bounded transaction at a time
			paid += await payBatch(goal, chest, open.slice(i, i + BATCH), now, {
				failures,
				signal,
			});
		}
	}
	failures.throwIfAny(
		`chests of the season ${goal.season} community goal were not paid`
	);
	return paid;
}

/* ----------------------------------- job ---------------------------------- */

export interface SeasonGoalRun {
	/** Chests paid by this run. */
	chests: number;
	/** This run made the running season's goal. */
	opened: boolean;
	/** Milestones this run stamped, like "Season 1: 20%". */
	reached: string[];
}

/** Count, stamp and pay one goal; closes it once its season is frozen. */
async function runGoal(
	goal: StoredSeasonGoal,
	excluded: Id[],
	now: Date,
	signal?: AbortSignal
): Promise<{ chests: number; fresh: number[] }> {
	const season = await seasonByNumber(goal.season);
	const totals = await seasonGoalTotals(goal.season, excluded);
	const percent = seasonGoalPercent(totals, goal.goals);
	const reached = new Set(goal.reached.map((r) => r.percent));
	const fresh = SEASON_GOAL_MILESTONES.filter(
		(m) => percent >= m.percent && !reached.has(m.percent)
	);
	for (const m of fresh) {
		// biome-ignore lint/performance/noAwaitInLoops: milestones are reached in order
		await reachMilestone(goal, m.percent, m.chest === null, now);
		reached.add(m.percent);
	}
	const chests = await payGoal(goal, reached, excluded, now, signal);
	if (season?.status === "frozen") {
		await SeasonGoalModel.updateOne(
			{ _id: goal._id },
			{ $set: { closedAt: now } }
		);
	}
	return { chests, fresh: fresh.map((m) => m.percent) };
}

/** Make the season's goal when it is due, then count and pay every open one. */
export async function runSeasonGoals(
	now: Date,
	opts: { signal?: AbortSignal } = {}
): Promise<SeasonGoalRun> {
	const excluded = await seasonExcludedIds({ fresh: true });
	const run: SeasonGoalRun = {
		chests: 0,
		opened: await openGoal(now, excluded),
		reached: [],
	};
	const goals = await SeasonGoalModel.find({ closedAt: null })
		.sort({ season: 1 })
		.lean<StoredSeasonGoal[]>();
	const failures = new Failures();
	for (const goal of goals) {
		const { season } = goal;
		// biome-ignore lint/performance/noAwaitInLoops: at most the season that ended and the running one
		const done = await failures.run(
			{ action: "seasons.goal_failed", season },
			() => runGoal(goal, excluded, now, opts.signal)
		);
		opts.signal?.throwIfAborted();
		run.chests += done?.chests ?? 0;
		run.reached.push(
			...(done?.fresh ?? []).map((p) => `Season ${season}: ${p}%`)
		);
	}
	if (run.opened || run.reached.length > 0 || failures.count > 0) {
		clearCache("seasons:goal");
	}
	failures.throwIfAny("season community goals were not paid in full");
	return run;
}

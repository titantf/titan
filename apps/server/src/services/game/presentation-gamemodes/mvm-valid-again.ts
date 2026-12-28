// MvM runs that count again (#1982). Staff call an invalid run valid with
// services/admin/mission-runs.ts; what it missed through the mark is then paid
// by the rules of any ranked run: the stars, the bonus XP, the roll for a
// blueprint and the new best times (#1980). The hourly job pays its first stars.
// Once: a run that was paid keeps its XP and gets no second. A mission that is
// too short pays a little XP only (#1993).
// Staff can also do it in the game while the run is played (`sm_validrun`).
import {
	type mongoose,
	NovusMissionCompletionModel,
	NovusWaveModel,
	ProfileModel,
} from "@hype/db";
import {
	MVM_RATING,
	type MvmCreditGrade,
	type MvmRunReward,
	type MvmStars,
	type MvmStarTimes,
} from "@hype/game-contract";

import type { EventCtx } from "../core/registry";
import { siteCtxIn } from "../core/site-ctx";
import { dropWithBonus } from "./mvm-drops";
import { dayIsPaid, ratingMilliXp, runStars } from "./mvm-rating";
import { type PaidPlayer, payRecords } from "./mvm-record-rewards";
import { isTooShort } from "./mvm-short-missions";
import type { TimeField } from "./mvm-times";

type Id = mongoose.Types.ObjectId;

/** Words in `unranked` that say no more than the mark itself. */
const MARK_WORDS = ["admin", "cheats", "skipped"];

/** Back to what the row would say without the mark: another reason stays. */
export const UNMARK: mongoose.UpdateWithAggregationPipeline = [
	{
		$set: {
			unranked: {
				$ifNull: [
					"$validUnranked",
					{ $cond: [{ $in: ["$unranked", MARK_WORDS] }, "", "$unranked"] },
				],
			},
		},
	},
	{ $unset: ["invalid", "invalidWave", "validUnranked"] },
];

/**
 * The game says the run counts, so its waves from before count too: a run stays
 * invalid to its end unless staff took the mark off in the game. A mark that
 * staff gave on the website stays.
 */
export async function countEarlierWaves(
	ctx: EventCtx,
	sessionId: Id
): Promise<void> {
	await NovusWaveModel.updateMany(
		{
			invalid: { $ne: "staff", $type: "string" },
			playedAt: { $lte: ctx.occurredAt },
			sessionId,
		},
		UNMARK,
		{ session: ctx.session, updatePipeline: true }
	);
}

interface Run extends TimeField {
	_id: Id;
	/** Away for too much of it: it pays them nothing (#1985). */
	afk?: boolean;
	bonusXp?: number;
	completedAt: Date;
	creditGrade?: MvmCreditGrade;
	/** Left out for runs from before #1980, which get no XP for a record. */
	rewards?: MvmRunReward[];
	sessionId: Id;
	stars?: MvmStars;
	starTimes?: number[];
	steamId: string;
	time: number;
	waves?: number;
	wavesPlayed?: number;
}

/**
 * The stars of the run now that it counts. Without star times there are none
 * yet: the hourly job rates it once the mission has them (./mvm-rate-again.ts).
 */
const starsNow = (run: Run): MvmStars | null =>
	run.starTimes?.length === 4
		? (Math.max(
				runStars(
					{ seconds: run.time, unranked: "" },
					run.starTimes as MvmStarTimes
				),
				run.stars ?? 1
			) as MvmStars)
		: (run.stars ?? null);

/** Whether a row says its player was paid, or never could be (a dev server's). */
const wasPaid = ({ bonusXp, rewards = [] }: Run): boolean =>
	bonusXp !== 0 || rewards.some(({ xp }) => xp !== undefined);

/** The player of a run that can be paid; null when they got the most of the day. */
async function owed(
	run: Run,
	session: mongoose.ClientSession
): Promise<{ ctx: EventCtx; player: PaidPlayer } | null> {
	const share =
		(run.wavesPlayed ?? 0) / (run.waves || Number.POSITIVE_INFINITY);
	if (
		run.afk ||
		share < MVM_RATING.minWaveShare ||
		(await dayIsPaid(run.steamId, run.completedAt, session))
	) {
		return null;
	}
	const profile = await ProfileModel.findOne(
		{ steamId: run.steamId },
		{ userId: 1 },
		{ session }
	).lean<{ userId?: Id }>();
	const ctx = profile?.userId
		? await siteCtxIn(
				{
					ledgerRef: { id: run._id, type: "NovusMissionCompletion" },
					type: "site.mvm.validAgain",
					userId: profile.userId,
				},
				session
			)
		: null;
	if (!(ctx && profile?.userId)) {
		return null; // the run still counts for the others
	}
	const { steamId } = run;
	const { rewards } = ctx;
	return {
		ctx,
		player: { dayPaid: false, rewards, steamId, userId: profile.userId },
	};
}

/** Pays one player's bonus and gives the rolls that come with it. */
async function payBonus(
	run: Run,
	stars: MvmStars | null,
	{ ctx, player }: { ctx: EventCtx; player: PaidPlayer },
	short: boolean
): Promise<void> {
	const baseMilliXp = ratingMilliXp(stars, run.creditGrade ?? null, short);
	if (baseMilliXp <= 0) {
		return;
	}
	const { xp } = await player.rewards.grant(
		player.userId,
		[{ baseMilliXp, kind: "xp", reason: "mvmRating" }],
		{ reason: "mvmRating" }
	);
	await NovusMissionCompletionModel.updateOne(
		{ _id: run._id },
		{ $set: { bonusXp: xp } },
		{ session: ctx.session }
	);
	if (!short) {
		await dropWithBonus(ctx, [run.steamId], run.completedAt);
	}
}

/** Pays the new best times of a run, by the board as it was at its end. */
async function payRunRecords(
	runs: readonly Run[],
	players: readonly PaidPlayer[],
	session: mongoose.ClientSession
): Promise<void> {
	const [run] = runs;
	if (!run || players.length === 0) {
		return;
	}
	const { extendedUpgrades, map, popfile, teamSize, x1000 } = run;
	const paid = await payRecords(
		{
			at: run.completedAt,
			field: { extendedUpgrades, map, popfile, teamSize, x1000 },
			seconds: run.time,
			sessionId: run.sessionId,
			team: [...new Set(runs.map(({ steamId }) => steamId))],
		},
		players,
		session
	);
	for (const [steamId, { passed, rewards }] of paid) {
		// biome-ignore lint/performance/noAwaitInLoops: a transaction runs one operation at a time
		await NovusMissionCompletionModel.updateOne(
			{ rewards: { $exists: true }, sessionId: run.sessionId, steamId },
			{ $push: { rewards: { $each: rewards } }, $set: { passed } },
			{ session }
		);
	}
}

/** Gives the players of a run what it missed while it was invalid. */
export async function payMissed(
	sessionId: Id,
	session: mongoose.ClientSession
): Promise<void> {
	// A run that is unranked for another reason pays nothing.
	const runs = await NovusMissionCompletionModel.find(
		{ sessionId, unranked: "" },
		null,
		{ session }
	).lean<Run[]>();
	// By player: a run whose end was sent twice has two rows of each.
	const paid = new Set(runs.filter(wasPaid).map(({ steamId }) => steamId));
	const players: PaidPlayer[] = [];
	const [first] = runs;
	const short = first ? await isTooShort(first, undefined, session) : false;
	for (const run of runs) {
		const stars = starsNow(run);
		if (stars !== null && stars !== run.stars) {
			// biome-ignore lint/performance/noAwaitInLoops: a transaction runs one operation at a time
			await NovusMissionCompletionModel.updateOne(
				{ _id: run._id },
				{ $set: { stars } },
				{ session }
			);
		}
		const due = paid.has(run.steamId) ? null : await owed(run, session);
		paid.add(run.steamId);
		if (due) {
			await payBonus(run, stars, due, short);
			if (run.rewards && !short) {
				players.push(due.player);
			}
		}
	}
	await payRunRecords(runs, players, session);
}

// Rates the MvM runs and waves that were finished before their mission had star
// times, or with the old times that were the same for every mission (#1483).
// Run by the hourly job `mvm-star-times`. Stars only go up, and the bonus XP
// that was missing is paid once: a run keeps the star times it was rated with
// (`starTimes`) and is never looked at again. A run that had no bonus before
// also gets the rolls (./mvm-drops.ts) and the red gems that come with one.
import {
	GameServerModel,
	type mongoose,
	NovusMissionCompletionModel,
	NovusStarTimesModel,
	NovusWaveModel,
	ProfileModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import {
	MVM_RATING,
	type MvmCreditGrade,
	type MvmStarPlan,
	type MvmStars,
} from "@hype/game-contract";

import { earnColouredGems } from "../../coloured-gems/earn";
import { grantProfileXp } from "../../core/grant-xp";
import { siteCtxIn } from "../core/site-ctx";
import { dropWithBonus } from "./mvm-drops";
import { dayIsPaid, ratingMilliXp, runStars } from "./mvm-rating";
import { isTooShort } from "./mvm-short-missions";
import { fieldId, starPlanOf } from "./mvm-star-times";
import { sameGroup, type TimeField } from "./mvm-times";

interface Run extends TimeField {
	_id: mongoose.Types.ObjectId;
	/** Away for too much of it: it pays them nothing (#1985). */
	afk?: boolean;
	bonusXp?: number;
	completedAt: Date;
	creditGrade?: MvmCreditGrade;
	mods?: string[];
	serverId?: mongoose.Types.ObjectId;
	stars?: MvmStars;
	steamId: string;
	time: number;
	unranked: string;
	waves?: number;
	wavesPlayed?: number;
}

/** The XP the better stars add, before boosts; 0 when this run pays no bonus. */
async function missingXp(
	run: Run,
	stars: MvmStars,
	short: boolean,
	session: mongoose.ClientSession
): Promise<number> {
	const grade = run.creditGrade ?? null;
	const before = ratingMilliXp(run.stars ?? null, grade, short);
	const missing = (ratingMilliXp(stars, grade, short) - before) / 1000;
	const share =
		(run.wavesPlayed ?? 0) / (run.waves || Number.POSITIVE_INFINITY);
	if (
		missing <= 0 ||
		run.afk ||
		run.unranked !== "" ||
		run.bonusXp === undefined || // a dev server's run
		share < MVM_RATING.minWaveShare
	) {
		return 0;
	}
	if (run.bonusXp > 0) {
		return missing;
	}
	// A bonus was due and not paid: the player had the day's last one already.
	return before > 0 || (await dayIsPaid(run.steamId, run.completedAt, session))
		? 0
		: missing;
}

/** The rolls of a bonus that is paid for the first time now. */
async function rollDrops(
	run: Run,
	userId: mongoose.Types.ObjectId,
	drop: typeof dropWithBonus,
	session: mongoose.ClientSession
): Promise<void> {
	const ctx = await siteCtxIn(
		{
			ledgerRef: { id: run._id, type: "NovusMissionCompletion" },
			type: "site.mvm.rateAgain",
			userId,
		},
		session
	);
	if (ctx) {
		await drop(ctx, [run.steamId], run.completedAt);
	}
}

/** The red gems of a bonus that is paid for the first time now. */
async function payGems(
	run: Run,
	userId: mongoose.Types.ObjectId,
	session: mongoose.ClientSession
): Promise<void> {
	const server = await GameServerModel.findById(
		run.serverId,
		{ trust: 1 },
		{ session }
	).lean<{ trust?: string | null }>();
	// Only our own servers pay coloured gems.
	if (server?.trust === "official") {
		await earnColouredGems({
			now: new Date(),
			ref: { id: run._id, type: "NovusMissionCompletion" },
			session,
			source: "mvmMission",
			userId,
		});
	}
}

/** False when the mission has no star times for a run with these modifiers. */
async function rateRun(
	run: Run,
	unmodded: MvmStarPlan,
	short: boolean,
	drop: typeof dropWithBonus
): Promise<boolean> {
	const plan = run.mods?.length
		? await starPlanOf(run, { mods: run.mods })
		: unmodded;
	if (!plan) {
		return false;
	}
	const rated = runStars(
		{ seconds: run.time, unranked: run.unranked },
		plan.times
	);
	const stars = Math.max(rated, run.stars ?? 1) as MvmStars;
	await withTransaction(async (session) => {
		const { modifiedCount } = await NovusMissionCompletionModel.updateOne(
			{ _id: run._id, starTimes: { $exists: false } },
			{ $set: { stars, starTimes: plan.times } },
			{ session }
		);
		if (modifiedCount !== 1) {
			return;
		}
		const xp = await missingXp(run, stars, short, session);
		if (xp <= 0) {
			return;
		}
		const profile = await ProfileModel.findOne(
			{ steamId: run.steamId },
			{ userId: 1 },
			{ session }
		).lean<{ userId?: mongoose.Types.ObjectId }>();
		if (!profile?.userId) {
			return;
		}
		const paid = await grantProfileXp(
			profile.userId,
			xp,
			{
				meta: { map: run.map, popfile: run.popfile, stars },
				reason: "game:mvmRating",
				ref: { id: run._id, type: "NovusMissionCompletion" },
			},
			session
		);
		await NovusMissionCompletionModel.updateOne(
			{ _id: run._id },
			{ $inc: { bonusXp: paid ?? 0 } },
			{ session }
		);
		if (paid && !run.bonusXp) {
			await payGems(run, profile.userId, session);
			if (!short) {
				await rollDrops(run, profile.userId, drop, session);
			}
		}
	});
	return true;
}

/** Stars for the ranked won waves of a mission that have none. */
async function rateWaves(field: TimeField, plan: MvmStarPlan): Promise<number> {
	const known = plan.waves.flatMap((times, i) => (times ? [i + 1] : []));
	const { modifiedCount } = await NovusWaveModel.updateMany(
		{
			...sameGroup(field),
			stars: { $exists: false },
			success: true,
			unranked: "",
			wave: { $in: known },
		},
		[
			{
				$set: {
					// One star, and one more for each star time the wave kept.
					stars: {
						$add: [
							1,
							{
								$size: {
									$filter: {
										as: "limit",
										cond: { $lte: ["$time", "$$limit"] },
										input: {
											$arrayElemAt: [plan.waves, { $subtract: ["$wave", 1] }],
										},
									},
								},
							},
						],
					},
				},
			},
		],
		{ updatePipeline: true }
	);
	return modifiedCount;
}

/**
 * Every mission, team size and difficulty with something to rate: the ones with a
 * row of star times, and the ones with a run without, which have no row while
 * their star times are listed (#7008).
 */
async function fieldsToRate(): Promise<TimeField[]> {
	const [stored, unrated] = await Promise.all([
		NovusStarTimesModel.find(
			{ teamSize: { $gt: 0 } },
			{ _id: 0, extendedUpgrades: 1, map: 1, popfile: 1, teamSize: 1, x1000: 1 }
		).lean<TimeField[]>(),
		NovusMissionCompletionModel.aggregate<{ _id: TimeField }>([
			{
				$match: {
					map: { $gt: "" },
					starTimes: { $exists: false },
					teamSize: { $gt: 0 },
					unranked: { $type: "string" },
					x1000: { $type: "bool" },
				},
			},
			{
				$group: {
					_id: {
						extendedUpgrades: { $eq: ["$extendedUpgrades", true] },
						map: "$map",
						popfile: { $ifNull: ["$popfile", ""] },
						teamSize: "$teamSize",
						x1000: "$x1000",
					},
				},
			},
		]),
	]);
	const fields = [...stored, ...unrated.map(({ _id }) => _id)];
	return [...new Map(fields.map((one) => [fieldId(one), one])).values()];
}

/** `drop` gives what comes with a bonus; tests give their own. */
export async function rateAgain(
	drop: typeof dropWithBonus = dropWithBonus
): Promise<{ runs: number; waves: number }> {
	const result = { runs: 0, waves: 0 };
	for (const field of await fieldsToRate()) {
		// biome-ignore lint/performance/noAwaitInLoops: one mission after the other keeps the job light
		const plan = await starPlanOf(field);
		if (!plan) {
			continue;
		}
		if (plan.waves.length > 0) {
			result.waves += await rateWaves(field, plan);
		}
		const runs = await NovusMissionCompletionModel.find({
			...sameGroup(field),
			starTimes: { $exists: false },
			unranked: { $type: "string" },
		}).lean<Run[]>();
		const short = runs.length > 0 && (await isTooShort(field));
		for (const run of runs) {
			// biome-ignore lint/performance/noAwaitInLoops: one run after the other, off the request path.
			result.runs += (await rateRun(run, plan, short, drop)) ? 1 : 0;
		}
	}
	return result;
}

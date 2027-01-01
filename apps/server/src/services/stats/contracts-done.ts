// Contracts completed (#1331): quests are retired, so the old daily contracts
// (`Profile.stats.questsCompleted`) and the contract runs a player finished
// count as one number everywhere it is shown: the profile, its featured
// stats, the leaderboards and the statistics dashboard.
import {
	ContractRunModel,
	type ContractRunStatus,
	type mongoose,
	ProfileModel,
} from "@hype/db";

import { workshopContracts } from "../game/challenges-contracts/workshop-runs";

type ObjectIdT = mongoose.Types.ObjectId;

/** A finished contract run (paid out or waiting to be claimed). */
export const CONTRACT_RUN_DONE: {
	status: { $in: ContractRunStatus[] };
} = {
	status: { $in: ["complete", "rewarded"] },
};

const whole = (value: unknown): number =>
	typeof value === "number" && Number.isFinite(value)
		? Math.max(0, Math.floor(value))
		: 0;

/** Contracts completed: finished contract runs plus the legacy quests. */
export const contractsCompleted = (
	runs: unknown,
	questsCompleted: unknown
): number => whole(runs) + whole(questsCompleted);

/** One player's finished contract runs. */
export function contractRunsOf(userId: ObjectIdT): Promise<number> {
	return ContractRunModel.countDocuments({
		...CONTRACT_RUN_DONE,
		userId,
	}).exec();
}

/**
 * One player's finished contract runs from one read: `all`, and `counted`
 * without those of contracts that players wrote (the workshop's). Only
 * `counted` goes toward flair and the Contractor coin (#6324).
 */
export async function finishedContractRuns(
	userId: ObjectIdT
): Promise<{ all: number; counted: number }> {
	const rows = await ContractRunModel.aggregate<{ _id: ObjectIdT; n: number }>([
		{ $match: { ...CONTRACT_RUN_DONE, userId } },
		{ $group: { _id: "$contractId", n: { $sum: 1 } } },
	]);
	const workshop = await workshopContracts(rows.map((row) => row._id));
	let all = 0;
	let counted = 0;
	for (const { _id, n } of rows) {
		all += n;
		counted += workshop.has(String(_id)) ? 0 : n;
	}
	return { all, counted };
}

/** Every finished contract run, for the dashboard's total. */
export function contractRunsTotal(): Promise<number> {
	return ContractRunModel.countDocuments(CONTRACT_RUN_DONE).exec();
}

/** Finished contract runs per player, for a page of board rows. */
export async function contractRunsByUser(
	userIds: readonly ObjectIdT[]
): Promise<Map<string, number>> {
	if (userIds.length === 0) {
		return new Map();
	}
	const rows = await ContractRunModel.aggregate<{ _id: ObjectIdT; n: number }>([
		{ $match: { ...CONTRACT_RUN_DONE, userId: { $in: [...userIds] } } },
		{ $group: { _id: "$userId", n: { $sum: 1 } } },
	]);
	return new Map(rows.map((row) => [String(row._id), row.n]));
}

/**
 * Adds each row's player's finished contract runs to its contractsCompleted
 * (which holds the legacy quests). `userIds[i]` is row i's player.
 */
export async function addContractRuns(
	rows: { contractsCompleted: number }[],
	userIds: readonly (ObjectIdT | null | undefined)[]
): Promise<void> {
	const runs = await contractRunsByUser(
		userIds.filter((id): id is ObjectIdT => Boolean(id))
	);
	rows.forEach((row, i) => {
		const runsOf = runs.get(String(userIds[i]));
		if (runsOf) {
			row.contractsCompleted += runsOf;
		}
	});
}

/** Finished contract runs per profile `country`, as stored (country board). */
export async function contractRunsByCountry(): Promise<Map<string, number>> {
	const rows = await ContractRunModel.aggregate<{ _id: unknown; n: number }>([
		{ $match: CONTRACT_RUN_DONE },
		{ $group: { _id: "$userId", n: { $sum: 1 } } },
		{
			$lookup: {
				as: "profile",
				foreignField: "userId",
				from: ProfileModel.collection.name,
				localField: "_id",
			},
		},
		{ $project: { "profile.country": 1, n: 1 } },
		{ $unwind: "$profile" },
		{ $group: { _id: "$profile.country", n: { $sum: "$n" } } },
	]);
	return new Map(rows.map((row) => [String(row._id ?? ""), row.n]));
}

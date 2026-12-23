// Team contracts in the contract history (#1251). When a team contract a game
// server ran (./team-contract-runs.ts) is won and pays its players,
// every paid player gets a normal contract run, the same `ContractRun` the
// contracts hub lists for personal contracts, so it shows in their history
// with a Team badge and counts wherever finished contracts are counted
// (profile stats, titles, Flair). The run is written already `rewarded`
// (the win paid its reward through the reward kernel; nothing is paid here),
// with category "team" so it never counts as a job or side contract (rank
// clears, the side daily cap), and the sweeps never see it (not open).
//
// Each entry of the pool has one `Contract` (kind "team", legacyId `team_<kind>`),
// created on first use. It is never offered: disabled, no tasks, no offers,
// and kept out of restock, the purge and the staff editor by
// `STAFF_CONTRACT_FILTER`.
import { TEAM_CONTRACT_NAMES } from "@hype/contracts/team-contracts";
import { ContractModel, ContractRunModel } from "@hype/db";
import type { TeamContractEntry } from "@hype/game-contract";

import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";

/** Stable id of the team contract of a pool entry (`Contract.legacyId`). */
export const teamContractKey = (kind: TeamContractEntry) => `team_${kind}`;

/** Player-facing name of a team contract. */
export const teamContractName = (kind: TeamContractEntry): string =>
	TEAM_CONTRACT_NAMES[kind];

const DESCRIPTION =
	"A team contract a server started by itself. Everyone on the team who helped win it was paid.";

/** The team contract of `kind`, created on first use (inside `ctx.session`). */
export async function ensureTeamContract(
	ctx: Pick<EventCtx, "session">,
	kind: TeamContractEntry
): Promise<ObjectId> {
	const contract = await ContractModel.findOneAndUpdate(
		{ legacyId: teamContractKey(kind) },
		{
			$set: {
				description: DESCRIPTION,
				enabled: false,
				kind: "team",
				name: teamContractName(kind),
			},
			$setOnInsert: { chance: 0, expireSeconds: 0, maxQuantity: 0 },
		},
		{
			projection: { _id: 1 },
			returnDocument: "after",
			session: ctx.session,
			upsert: true,
		}
	).lean<{ _id: ObjectId }>();
	if (!contract) {
		throw new Error(`Team contract ${teamContractKey(kind)} was not written`);
	}
	return contract._id;
}

export interface TeamContractPaid {
	steamId: string;
	userId: ObjectId;
	/** XP the reward kernel actually granted (boosts included). */
	xp: number;
}

/**
 * One `rewarded` contract run per paid player of a won run. A player
 * who already has the entry of `runId` gets nothing more, so a retried
 * completion never writes a second one. Grants nothing.
 */
export async function recordTeamContractRuns(
	ctx: Pick<EventCtx, "occurredAt" | "session" | "touch">,
	run: {
		kind: TeamContractEntry;
		paid: readonly TeamContractPaid[];
		runId: ObjectId;
		startedAt: Date;
	}
): Promise<number> {
	if (run.paid.length === 0) {
		return 0;
	}
	const contractId = await ensureTeamContract(ctx, run.kind);
	const have = await ContractRunModel.find(
		{
			"team.runId": run.runId,
			userId: { $in: run.paid.map((p) => p.userId) },
		},
		{ userId: 1 },
		{ session: ctx.session }
	).lean<{ userId: ObjectId }[]>();
	const done = new Set(have.map((r) => String(r.userId)));
	const rows = run.paid
		.filter((p) => !done.has(String(p.userId)))
		.map((p) => ({
			acceptedAt: run.startedAt,
			category: "team" as const,
			completedAt: ctx.occurredAt,
			contractId,
			rewardedAt: ctx.occurredAt,
			score: 0,
			status: "rewarded" as const,
			steamId: p.steamId,
			team: {
				kind: run.kind,
				runId: run.runId,
				xp: Math.max(0, Math.floor(p.xp)),
			},
			userId: p.userId,
		}));
	if (rows.length > 0) {
		await ContractRunModel.insertMany(rows, { session: ctx.session });
	}
	for (const row of rows) {
		ctx.touch(row.steamId, "contracts");
	}
	return rows.length;
}

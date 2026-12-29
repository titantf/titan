// Contract Booster (#1066): progress on one of the player's contracts (the
// newest pinned one, else the newest) counts double for CONTRACT_BOOST_SECONDS. The boost is tied to that run and stored on the
// profile (`contractBoost`); counters double each delta after the per-event
// cap (`clampDelta`), never past the goal. Refused before the unit is spent:
// no active run, a player job (paid from its author's escrow) or a boost
// still running on one of their contracts.
import { ProfileModel } from "@hype/db";

import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import {
	activeRuns,
	contractInfos,
	type Id,
	type Session,
} from "./contract-info";

export const CONTRACT_BOOSTER_FUNCTION = "Item_ContractBooster";

export const CONTRACT_BOOST_SECONDS = 45 * 60;

export const CONTRACT_BOOST_MESSAGES = {
	CONTRACT_BOOST_ACTIVE:
		"A Contract Booster is already running on one of your contracts. The item was not consumed.",
	CONTRACT_NONE:
		"You need an active contract to use a Contract Booster. The item was not consumed.",
	CONTRACT_PLAYER_JOB:
		"A Contract Booster does not work on workshop contracts. The item was not consumed.",
} as const;

export interface ContractBoost {
	runId: Id;
	until: Date;
}

/** True while `boost` doubles progress on run `runId` at `at`. */
export const boostsRun = (
	boost: { runId?: unknown; until?: Date | null } | null | undefined,
	runId: Id,
	at: Date
): boolean =>
	Boolean(
		boost?.until &&
			String(boost.runId) === String(runId) &&
			boost.until.getTime() > at.getTime()
	);

/** Double a positive counter delta under a booster (the goal still caps it). */
export const boostDelta = (n: number, factor: number) =>
	n > 0 ? n * factor : n;

/** The player's Contract Booster, if any (read by the counters). */
export async function contractBoostOf(
	userId: Id | ObjectId,
	session?: Session
): Promise<ContractBoost | null> {
	const profile = await ProfileModel.findOne(
		{ userId },
		{ contractBoost: 1 },
		session ? { session } : {}
	).lean<{ contractBoost?: ContractBoost | null }>();
	return profile?.contractBoost ?? null;
}

/**
 * The run a booster goes on: the newest pinned one, else the newest, never a
 * player job. Null when the player is on no other contract.
 */
async function runToBoost(
	runs: Awaited<ReturnType<typeof activeRuns>>,
	session?: Session
) {
	const infos = await contractInfos(
		runs.map((r) => r.contractId),
		session
	);
	const known = runs.filter((r) => infos.has(String(r.contractId)));
	const own = known.filter((r) => !infos.get(String(r.contractId))?.player);
	return {
		onlyJobs: known.length > 0 && own.length === 0,
		run: own.find((r) => r.pinned) ?? own[0] ?? null,
	};
}

/**
 * Arm a Contract Booster on one of the player's contracts, inside the consume
 * transaction and before the unit is spent (rejects CONTRACT_NONE,
 * CONTRACT_PLAYER_JOB, CONTRACT_BOOST_ACTIVE). Returns when it ends.
 */
export async function armContractBooster(
	ctx: EventCtx,
	userId: ObjectId
): Promise<Date> {
	const runs = await activeRuns(userId, ctx.session);
	const { onlyJobs, run } = await runToBoost(runs, ctx.session);
	if (onlyJobs) {
		ctx.reject(
			"CONTRACT_PLAYER_JOB",
			CONTRACT_BOOST_MESSAGES.CONTRACT_PLAYER_JOB
		);
	}
	if (!run) {
		return ctx.reject("CONTRACT_NONE", CONTRACT_BOOST_MESSAGES.CONTRACT_NONE);
	}
	const now = ctx.occurredAt;
	const until = new Date(now.getTime() + CONTRACT_BOOST_SECONDS * 1000);
	// Atomic like the Golden Key: only when no boost is still running on any
	// contract they are on, so a second one never cuts the first short.
	const res = await ProfileModel.updateOne(
		{
			$nor: [
				{
					"contractBoost.runId": { $in: runs.map((r) => r._id) },
					"contractBoost.until": { $gt: now },
				},
			],
			userId,
		},
		{ $set: { contractBoost: { runId: run._id, until } } },
		{ session: ctx.session }
	);
	if (res.modifiedCount !== 1) {
		ctx.reject(
			"CONTRACT_BOOST_ACTIVE",
			CONTRACT_BOOST_MESSAGES.CONTRACT_BOOST_ACTIVE
		);
	}
	ctx.audit({
		contractBoostRunId: String(run._id),
		contractBoostUntil: Math.floor(until.getTime() / 1000),
	});
	return until;
}

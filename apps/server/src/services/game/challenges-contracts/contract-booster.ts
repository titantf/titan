// Contract Booster (#1066): progress on the player's tracked contract (the
// newest active run, the one `applyContractCounters` advances) counts double
// for CONTRACT_BOOST_SECONDS. The boost is tied to that run and stored on the
// profile (`contractBoost`); counters double each delta after the per-event
// cap (`clampDelta`), never past the goal. Refused before the unit is spent:
// no active run, a player job (paid from its author's escrow) or a boost
// still running on that run.
import { ContractRunModel, ProfileModel } from "@hype/db";

import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import { contractInfos, type Id, type Session } from "./contract-info";

export const CONTRACT_BOOSTER_FUNCTION = "Item_ContractBooster";

export const CONTRACT_BOOST_SECONDS = 45 * 60;

export const CONTRACT_BOOST_MESSAGES = {
	CONTRACT_BOOST_ACTIVE:
		"A Contract Booster is already running on your contract. The item was not consumed.",
	CONTRACT_NONE:
		"You need an active contract to use a Contract Booster. The item was not consumed.",
	CONTRACT_PLAYER_JOB:
		"A Contract Booster does not work on workshop contracts. The item was not consumed.",
} as const;

export interface ContractBoost {
	runId: Id;
	until: Date;
}

/** The run counters advance: the newest active run of the player. */
export const trackedRun = (userId: Id | ObjectId, session?: Session) =>
	ContractRunModel.findOne(
		{ status: "active", userId },
		{ acceptedAt: 1, contractId: 1, score: 1 },
		session ? { session } : {}
	)
		.sort({ acceptedAt: -1, _id: -1 })
		.lean();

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

/**
 * Counter multiplier on run `runId` (#1066): 2 while a Contract Booster runs on
 * it, else 1. Never on player jobs (the booster is refused there).
 */
export async function contractBoostFactor(
	ctx: EventCtx,
	runId: Id,
	playerJob: boolean
): Promise<number> {
	if (playerJob || !ctx.userId) {
		return 1;
	}
	const boost = await contractBoostOf(ctx.userId as Id, ctx.session);
	return boostsRun(boost, runId, ctx.occurredAt) ? 2 : 1;
}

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
 * Arm a Contract Booster on the tracked run, inside the consume transaction
 * and before the unit is spent (rejects CONTRACT_NONE, CONTRACT_PLAYER_JOB,
 * CONTRACT_BOOST_ACTIVE). Returns when it ends.
 */
export async function armContractBooster(
	ctx: EventCtx,
	userId: ObjectId
): Promise<Date> {
	const run = await trackedRun(userId, ctx.session);
	const info = run
		? (await contractInfos([run.contractId], ctx.session)).get(
				String(run.contractId)
			)
		: undefined;
	if (!(run && info)) {
		return ctx.reject("CONTRACT_NONE", CONTRACT_BOOST_MESSAGES.CONTRACT_NONE);
	}
	if (info.player) {
		ctx.reject(
			"CONTRACT_PLAYER_JOB",
			CONTRACT_BOOST_MESSAGES.CONTRACT_PLAYER_JOB
		);
	}
	const now = ctx.occurredAt;
	const until = new Date(now.getTime() + CONTRACT_BOOST_SECONDS * 1000);
	// Atomic like the Golden Key: only when no boost is still running on this run.
	const res = await ProfileModel.updateOne(
		{
			$nor: [
				{
					"contractBoost.runId": run._id,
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

// The stored rows behind the contract definitions (./contract-info.ts): the
// contracts, their game meta and what staff contracts pay. On their own, so a
// caller can begin the reads before it knows which contracts it needs
// (../../../lib/read-ahead.ts, #3182).
import {
	ContractModel,
	GameContractMetaModel,
	GameContractRewardModel,
	type mongoose,
} from "@hype/db";

import type { Reader } from "../../../lib/read-ahead";

/** Ids as documents have them, or as text. */
export type Ids = readonly (mongoose.Types.ObjectId | string)[];

type Session = mongoose.ClientSession;

/** A read a caller has begun, that gives the same rows as `T`. */
export type RowsOf<T extends (...args: never[]) => Promise<unknown[]>> = Reader<
	Awaited<ReturnType<T>>[number]
>;

/** `enabledOnly`: without the ones staff turned off. */
export async function contractRows(
	ids: Ids,
	session?: Session,
	enabledOnly = false
) {
	return await ContractModel.find(
		{ _id: { $in: ids }, ...(enabledOnly ? { enabled: true } : {}) },
		{
			acceptSound: 1,
			campaignSetId: 1,
			description: 1,
			kind: 1,
			name: 1,
			origin: 1,
		},
		session ? { session } : {}
	).lean();
}

export async function metaRows(ids: Ids, session?: Session) {
	return await GameContractMetaModel.find(
		{ contractId: { $in: ids } },
		{
			author: 1,
			category: 1,
			contractId: 1,
			entryFee: 1,
			level: 1,
			minLevel: 1,
			scoreGoal: 1,
			tier: 1,
			timeLimitSeconds: 1,
		},
		session ? { session } : {}
	).lean();
}

export async function contractRewardRows(ids: Ids) {
	return await GameContractRewardModel.find(
		{ contractId: { $in: ids } },
		{ contractId: 1, itemId: 1, quantity: 1 }
	).lean();
}

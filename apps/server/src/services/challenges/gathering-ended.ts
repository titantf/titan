// One-time data step (#1495): the Titan.TF 2026 Gathering ended on 20 December
// 2026, but ./unlock-past.ts took its pack's end date off and ./theme-jobs.ts
// then made its challenges jobs. This switches those jobs off and puts the
// pack's own end date back. Nothing is deleted but the offers on the board: a
// player who holds one of the jobs finishes it, finished ones stay
// (services/progression/contracts.ts `purgeDisabledRuns`).
//
// To undo: the marker in `data_migrations` has the jobs that were on and the
// pack's end date from before the step.
import {
	ChallengeModel,
	ChallengeSetModel,
	ContractModel,
	ContractOfferModel,
	mongoose,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { GATHERING_2026_PACK_ID } from "./event-packs";
import { type PackBefore, UNLOCK_PAST_MIGRATION_ID } from "./unlock-past";

export const GATHERING_ENDED_MIGRATION_ID = "gathering-2026-ended-1495";

export interface GatheringEnded {
	/** The jobs switched off; every one of them was on. */
	jobs: { id: string; name: string }[];
	/** Offers taken off the board. */
	offers: number;
	/** The pack's end date before and after; null when it is not in this database. */
	pack: { after: Date | null; before: Date | null; id: string } | null;
}

interface Marker extends Partial<GatheringEnded> {
	_id: string;
	at: Date;
	/** On the marker of ./unlock-past.ts. */
	unexpired?: PackBefore[];
}

const markers = () => mongoose.connection.collection<Marker>("data_migrations");

/** Puts the end date ./unlock-past.ts took off back on; a newer one stays. */
async function endPack(
	packId: mongoose.Types.ObjectId,
	session: mongoose.ClientSession
): Promise<GatheringEnded["pack"]> {
	const pack = await ChallengeSetModel.findById(
		packId,
		{ expiresAt: 1 },
		{ session }
	).lean();
	if (!pack) {
		return null;
	}
	const before = pack.expiresAt ?? null;
	const unlocked = await markers().findOne(
		{ _id: UNLOCK_PAST_MIGRATION_ID },
		{ session }
	);
	const original = unlocked?.unexpired?.find(
		(p) => p.id === GATHERING_2026_PACK_ID
	)?.expiresAt;
	const after = before ?? original ?? null;
	if (after !== before) {
		await ChallengeSetModel.updateOne(
			{ _id: packId },
			{ $set: { expiresAt: after } },
			{ session }
		);
	}
	return { after, before, id: GATHERING_2026_PACK_ID };
}

async function runOnce(
	now: Date,
	session: mongoose.ClientSession
): Promise<GatheringEnded | null> {
	const ran = await markers().findOne(
		{ _id: GATHERING_ENDED_MIGRATION_ID },
		{ session }
	);
	if (ran) {
		return null;
	}
	const packId = new mongoose.Types.ObjectId(GATHERING_2026_PACK_ID);
	const pack = await endPack(packId, session);
	const challenges = await ChallengeModel.find(
		{ setId: packId },
		{ _id: 1 },
		{ session }
	).lean();
	const jobs = await ContractModel.find(
		{ enabled: true, sourceChallengeId: { $in: challenges.map((c) => c._id) } },
		{ name: 1 },
		{ session }
	).lean();
	const ids = jobs.map((job) => job._id);
	await ContractModel.updateMany(
		{ _id: { $in: ids } },
		{ $set: { enabled: false } },
		{ session }
	);
	const { deletedCount: offers } = await ContractOfferModel.deleteMany(
		{ contractId: { $in: ids } },
		{ session }
	);
	const result: GatheringEnded = {
		jobs: jobs.map((job) => ({ id: String(job._id), name: job.name ?? "" })),
		offers,
		pack,
	};
	await markers().insertOne(
		{ _id: GATHERING_ENDED_MIGRATION_ID, at: now, ...result },
		{ session }
	);
	return result;
}

/** Runs the step once; null when the marker says it already ran. */
export async function endGatheringOnce(
	now = new Date()
): Promise<GatheringEnded | null> {
	try {
		return await withTransaction((session) => runOnce(now, session));
	} catch (error) {
		// Another replica wrote the marker first.
		if (isDuplicateKeyError(error)) {
			return null;
		}
		throw error;
	}
}

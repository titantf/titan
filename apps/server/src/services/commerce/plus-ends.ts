// The record of Titan+ that staff ended early (`Profile.plusEnds`), for the
// loyalty crest (./plus-loyalty): the time that was taken away unused, and the
// time that was really used under a lifetime membership. `endPlus`
// (./subscriber-end) writes it; the crest reads it; a refund lowers it.
//
// Ended before this was stored: no entry, and the crest counts as it did then.
import { DonationModel, ProfileModel } from "@hype/db";

import type { ClientSession, ObjectId } from "./types";

export interface PlusEnd {
	at: Date;
	/** Time used under the lifetime membership that ended, in ms (0 for timed). */
	lifetimeMs: number;
	/** Counted time taken away before it was used, in ms. */
	takenMs: number;
}

/** What an end needs to know of the player's records (./plus-loyalty). */
interface OwnTime {
	firstAt: number | null;
	grantedMs: number;
	removedMs: number;
}

/** Counted time that nothing took back yet. */
const ownMs = (r: OwnTime) => Math.max(0, r.grantedMs - r.removedMs);

/**
 * Timed Titan+ ended with `removedMs` still to come. Time that never counted
 * (the free trial) is no loss for the crest, so never more than the own time.
 */
export const timedEnd = (r: OwnTime, removedMs: number, at: Date): PlusEnd => ({
	at,
	lifetimeMs: 0,
	takenMs: Math.min(ownMs(r), removedMs),
});

/**
 * Lifetime Titan+ ended, used since `from` (null: no start on record, so none
 * of it counts). Own time stays counted as far as it was used before that
 * start; the rest went when the membership ended.
 */
export function lifetimeEnd(
	r: OwnTime,
	from: number | null,
	at: Date
): PlusEnd {
	const start = Math.min(from ?? at.getTime(), at.getTime());
	const own = ownMs(r);
	const usedBefore =
		r.firstAt === null ? own : Math.min(own, Math.max(0, start - r.firstAt));
	return {
		at,
		lifetimeMs: at.getTime() - start,
		takenMs: own - usedBefore,
	};
}

/** Every recorded end of one player, oldest first. */
export async function plusEndsOf(
	userId: ObjectId,
	session?: ClientSession | null
): Promise<PlusEnd[]> {
	const profile = await ProfileModel.findOne({ userId }, { plusEnds: 1 })
		.session(session ?? null)
		.lean<{ plusEnds?: PlusEnd[] }>();
	return profile?.plusEnds ?? [];
}

/**
 * A payment is refunded: its Donation goes, so the crest must not take the same
 * time off again for an end. Lowers the first end after the payment (an end
 * leaves nothing for a later one) by up to `ms` and returns how much: that time
 * is gone already, so the refund must not shorten Titan+ for it. Call it before
 * the Donation is deleted; without one it does nothing.
 */
export async function takeFromEnds(
	userId: ObjectId,
	paymentOrderId: ObjectId | undefined,
	ms: number,
	session: ClientSession
): Promise<number> {
	if (!(paymentOrderId && ms > 0)) {
		return 0;
	}
	const donation = await DonationModel.findOne({ paymentOrderId }, { date: 1 })
		.session(session)
		.lean<{ date?: Date | null }>();
	if (!donation) {
		return 0;
	}
	const paidAt = donation.date?.getTime() ?? 0;
	const ends = await plusEndsOf(userId, session);
	const end = ends.find((e) => e.at.getTime() >= paidAt);
	const share = Math.min(ms, end?.takenMs ?? 0);
	if (!end || share <= 0) {
		return 0;
	}
	await ProfileModel.updateOne(
		{ "plusEnds.at": end.at, userId },
		{ $inc: { "plusEnds.$.takenMs": -share } },
		{ session }
	);
	return share;
}

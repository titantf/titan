// Renewal stops, the Mongo side (model: @hype/db commerce-renewal-stops).
//
// A ban asks for a stop with `requestRenewalStop` inside its own
// transaction, so the stop is recorded exactly when the ban is and the ban
// never waits on Polar. The job (./renewal-stop-run) then claims due rows one
// at a time, and each run either closes the request it read or schedules the
// next attempt. A row is never dropped: Polar being down only delays it.
// Nothing here undoes a stop; an unban does not touch these rows.
//
// Each request records when the player's ban ends (the longest ban in force,
// as mirrored on the user). The run ends only the subscriptions whose paid
// period ends while that ban is still in force (`banOutlasts`); the others
// are left renewing, since the player can sign in and cancel them. A later,
// longer ban is a new request, so it re-opens the row and checks again.
import {
	PlusSubscriptionModel,
	type RENEWAL_STOP_OUTCOMES,
	RenewalStopModel,
	UserModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { CHARGING_SUBSCRIPTION } from "./staff-perk";
import type { ClientSession, ObjectId } from "./types";

type Id = string | ObjectId;

/** First retry this long after a failed attempt; doubles per attempt. */
export const RENEWAL_STOP_RETRY_BASE_MS = 60_000;
/** Longest wait between two attempts (Polar down for a long time). */
export const RENEWAL_STOP_RETRY_MAX_MS = 6 * 3_600_000;
/** A claimed row is due again this long after its claim if the run never settles it. */
export const RENEWAL_STOP_LEASE_MS = 5 * 60_000;

/** Wait before the next attempt after `attempts` failed ones (1 or more). */
export const renewalStopRetryMs = (attempts: number) =>
	Math.min(
		RENEWAL_STOP_RETRY_MAX_MS,
		RENEWAL_STOP_RETRY_BASE_MS * 2 ** Math.max(0, attempts - 1)
	);

export type RenewalStopOutcome = (typeof RENEWAL_STOP_OUTCOMES)[number];

/** What a run found for one subscription. */
export interface RenewalStopResult {
	currentPeriodEnd: Date | null;
	outcome: RenewalStopOutcome;
	polarSubscriptionId: string;
}

/** A row as claimed by a run. */
export interface ClaimedStop {
	_id: ObjectId;
	attempts: number;
	/** When the ban ends; null (or absent) for a permanent ban. */
	banEndsAt?: Date | null;
	requestedAt: Date;
	userId: ObjectId;
}

export interface RenewalStopRequest {
	/** The ban that asks (left out when the backstop sweep found the ban). */
	banId?: Id | null | undefined;
	userId: Id;
}

/**
 * Whether a ban that ends at `banEndsAt` (null: permanent) is still in force
 * when a paid period that ends at `periodEnd` does, so the player cannot sign
 * in to cancel before it renews. An unknown period end counts only for a
 * permanent ban.
 */
export const banOutlasts = (
	banEndsAt: Date | null,
	periodEnd: Date | null | undefined
) =>
	banEndsAt === null ||
	(periodEnd instanceof Date && banEndsAt.getTime() >= periodEnd.getTime());

const pendingFields = (now: Date, banEndsAt: Date | null) => ({
	attempts: 0,
	banEndsAt,
	nextAttemptAt: now,
	reason: "ban" as const,
	requestedAt: now,
	status: "pending" as const,
});

/** A user's ban mirror: banned, and until when (null or absent: permanent). */
interface BanMirror {
	banExpires?: Date | null;
	banned?: boolean | null;
}

/** When the mirrored ban ends: null when permanent, `now` when there is none. */
const banEndOf = (user: BanMirror | null, now: Date) =>
	user?.banned ? (user.banExpires ?? null) : now;

/**
 * Ask for the player's subscriptions to end at the period end. Call it in
 * the ban's transaction (`session`), after the ban is mirrored onto the user:
 * the row records when the longest ban in force ends. A new request re-opens
 * a row that is already done, so a second ban checks Polar again.
 */
export async function requestRenewalStop(
	request: RenewalStopRequest,
	session: ClientSession,
	now = new Date()
): Promise<void> {
	const user = await UserModel.findById(request.userId, {
		banExpires: 1,
		banned: 1,
	})
		.session(session)
		.lean<BanMirror>();
	await RenewalStopModel.updateOne(
		{ userId: request.userId },
		{
			$set: {
				...pendingFields(now, banEndOf(user, now)),
				...(request.banId ? { banId: request.banId } : {}),
			},
			$unset: { doneAt: 1, lastError: 1 },
		},
		{ session, upsert: true }
	);
}

/** Most banned users the backstop sweep looks at per run. */
const BACKSTOP_LIMIT = 500;

/**
 * Backstop: a player who is banned now (User.banned, not expired) and still
 * has a renewing subscription on record (a refused last payment included), but
 * no stop row at all, gets one.
 * Covers bans written by paths that do not call `requestRenewalStop` (the
 * Better Auth admin endpoint, imported legacy bans). A player who already has
 * a row is left alone, so this never re-opens a finished stop. Returns the
 * number of rows created.
 */
export async function requestMissingRenewalStops(
	now = new Date()
): Promise<number> {
	const renewing: ObjectId[] = await PlusSubscriptionModel.distinct(
		"userId",
		CHARGING_SUBSCRIPTION
	);
	if (renewing.length === 0) {
		return 0;
	}
	const withRow = new Set(
		(
			await RenewalStopModel.distinct("userId", { userId: { $in: renewing } })
		).map(String)
	);
	const candidates = renewing.filter((id) => !withRow.has(String(id)));
	if (candidates.length === 0) {
		return 0;
	}
	const banned = await UserModel.find(
		{
			$or: [{ banExpires: null }, { banExpires: { $gt: now } }],
			_id: { $in: candidates },
			banned: true,
		},
		{ _id: 1, banExpires: 1, banned: 1 }
	)
		.limit(BACKSTOP_LIMIT)
		.lean<(BanMirror & { _id: ObjectId })[]>();
	const created = await Promise.all(
		banned.map(async (user) => {
			try {
				const res = await RenewalStopModel.updateOne(
					{ userId: user._id },
					{ $setOnInsert: pendingFields(now, banEndOf(user, now)) },
					{ upsert: true }
				);
				return res.upsertedCount;
			} catch (error) {
				// A ban wrote the row at the same moment: it exists, as wanted.
				if (isDuplicateKeyError(error)) {
					return 0;
				}
				throw error;
			}
		})
	);
	return created.reduce((sum, n) => sum + n, 0);
}

/** Ids of rows due at `now`, oldest due first. */
export async function dueRenewalStops(
	now: Date,
	limit: number
): Promise<ObjectId[]> {
	const rows = await RenewalStopModel.find(
		{ nextAttemptAt: { $lte: now }, status: "pending" },
		{ _id: 1 }
	)
		.sort({ nextAttemptAt: 1 })
		.limit(limit)
		.lean<{ _id: ObjectId }[]>();
	return rows.map((r) => r._id);
}

/**
 * Claim one due row: count the attempt and push its due time out by the
 * lease, so a run that dies half way is retried after the lease. Null when
 * the row is no longer due (done, or claimed by another run).
 */
export async function claimRenewalStop(
	id: ObjectId,
	now: Date
): Promise<ClaimedStop | null> {
	return await RenewalStopModel.findOneAndUpdate(
		{ _id: id, nextAttemptAt: { $lte: now }, status: "pending" },
		{
			$inc: { attempts: 1 },
			$set: { nextAttemptAt: new Date(now.getTime() + RENEWAL_STOP_LEASE_MS) },
		},
		{
			projection: { attempts: 1, banEndsAt: 1, requestedAt: 1, userId: 1 },
			returnDocument: "after",
		}
	).lean<ClaimedStop>();
}

/** Outcomes after which Polar has the subscription set to end. */
const ENDING_OUTCOMES: ReadonlySet<RenewalStopOutcome> = new Set([
	"already_ending",
	"set_to_end",
]);

/**
 * Record a successful run. The local subscription rows that Polar now has
 * set to end are marked so at once (the webhook says the same later), so
 * nothing here treats them as renewing; rows left renewing (`not_needed`)
 * or unknown to Polar (`gone`) are not touched. The stop row is closed only
 * if no new request came in since the claim (a new one runs again, which is
 * harmless). Returns whether the row was closed.
 */
export async function closeRenewalStop(
	claim: ClaimedStop,
	results: readonly RenewalStopResult[],
	now: Date
): Promise<boolean> {
	const ending = results
		.filter((r) => ENDING_OUTCOMES.has(r.outcome))
		.map((r) => r.polarSubscriptionId);
	if (ending.length > 0) {
		await PlusSubscriptionModel.updateMany(
			{ polarSubscriptionId: { $in: ending } },
			{ $set: { cancelAtPeriodEnd: true } }
		);
	}
	const res = await RenewalStopModel.updateOne(
		{ _id: claim._id, requestedAt: claim.requestedAt, status: "pending" },
		{
			$set: { doneAt: now, status: "done", subscriptions: [...results] },
			$unset: { lastError: 1 },
		}
	);
	return res.modifiedCount === 1;
}

/** Record a failed run: try again after the back-off for its attempt count. */
export async function deferRenewalStop(
	claim: ClaimedStop,
	error: string,
	now: Date
): Promise<Date> {
	const next = new Date(now.getTime() + renewalStopRetryMs(claim.attempts));
	await RenewalStopModel.updateOne(
		{ _id: claim._id, requestedAt: claim.requestedAt, status: "pending" },
		{ $set: { lastError: error.slice(0, 2000), nextAttemptAt: next } }
	);
	return next;
}

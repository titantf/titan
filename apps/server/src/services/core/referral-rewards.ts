// Referral rewards: paid once, and only after the referred account has shown
// it is real (level + play time, ./referral-rules). A referral is recorded as
// "waiting" by `claimReferral` (./referrals); this file decides what happens
// to it, from the reward job and from a visit of the referrals page.
//
// Exactly once: the reward is credited in the same transaction that flips the
// row from "waiting" to "paid" (a conditional update). Whoever loses the race
// for that flip (job against page visit, two visits) finds no waiting row and
// does nothing. Rows without a `status` were paid before the gate existed and
// are never touched.

import type {
	ReferralCheckResult,
	ReferralItem,
	ReferralProgress,
	ReferralState,
	ReferralsOverview,
} from "@hype/contracts/referrals";
import {
	GamePlaytimeDayModel,
	type mongoose,
	ProfileModel,
	REFERRAL_REWARD_GEMS,
	ReferralModel,
	type ReferralStatus,
	UserModel,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";

import { calculateLevel } from "./level";
import { notify } from "./notifications";
import {
	REFERRAL_CAP_WINDOW_MS,
	REFERRAL_MAX_PAID_PER_30_DAYS,
	REFERRAL_MAX_PAID_TOTAL,
	REFERRAL_MIN_LEVEL,
	REFERRAL_MIN_PLAY_SECONDS,
	REFERRAL_QUALIFY_DAYS,
	REFERRAL_RULES,
	referralDeadline,
} from "./referral-rules";
import { toUserHit } from "./search";

type ObjectId = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

export interface ReferralRow {
	_id: ObjectId;
	closedAt?: Date | null;
	createdAt: Date;
	legacyId?: unknown;
	paidAt?: Date | null;
	referredId?: ObjectId | null;
	referredSteamId: string;
	referrerId?: ObjectId | null;
	referrerSteamId: string;
	rewardGems?: number | null;
	status?: ReferralStatus | null;
}

/** A row without a status was paid when it was created (before the gate). */
export const referralStateOf = (row: Pick<ReferralRow, "status">) =>
	(row.status ?? "paid") as ReferralState;

/** Rows that count as paid: status "paid", or no status at all (old rows). */
const PAID: { $in: (ReferralStatus | null)[] } = { $in: ["paid", null] };

/* -------------------------------- progress -------------------------------- */

interface Standing extends ReferralProgress {
	/** Either account is banned: nothing is paid while that is so. */
	blocked: boolean;
}

/**
 * Level and play time of the referred account of each row (one batched read
 * per collection). Play time is the non-idle seconds of the daily buckets,
 * which only hold days since the account was created.
 */
export async function loadStandings(
	rows: ReferralRow[]
): Promise<Map<string, Standing>> {
	const steamIds = [...new Set(rows.map((r) => r.referredSteamId))];
	const userIds = rows.flatMap((r) =>
		[r.referredId, r.referrerId].filter((id): id is ObjectId => Boolean(id))
	);
	const [profiles, played, banned] = await Promise.all([
		ProfileModel.find({ steamId: { $in: steamIds } }, { score: 1, steamId: 1 })
			.lean<{ score?: number; steamId: string }[]>()
			.exec(),
		GamePlaytimeDayModel.aggregate<{ _id: string; afk: number; total: number }>(
			[
				{ $match: { steamId: { $in: steamIds } } },
				{
					$group: {
						_id: "$steamId",
						afk: { $sum: "$afk" },
						total: { $sum: "$total" },
					},
				},
			]
		),
		UserModel.find({ _id: { $in: userIds }, banned: true }, { _id: 1 })
			.lean<{ _id: ObjectId }[]>()
			.exec(),
	]);
	const levelBySteam = new Map(
		profiles.map((p) => [p.steamId, calculateLevel(p.score ?? 0)])
	);
	const playBySteam = new Map(
		played.map((p) => [p._id, Math.max(0, p.total - p.afk)])
	);
	const bannedIds = new Set(banned.map((u) => String(u._id)));
	return new Map(
		rows.map((r) => [
			String(r._id),
			{
				blocked:
					bannedIds.has(String(r.referredId)) ||
					bannedIds.has(String(r.referrerId)),
				level: levelBySteam.get(r.referredSteamId) ?? 1,
				minLevel: REFERRAL_MIN_LEVEL,
				minPlaySeconds: REFERRAL_MIN_PLAY_SECONDS,
				playSeconds: playBySteam.get(r.referredSteamId) ?? 0,
			},
		])
	);
}

const reachedBar = (s: Standing) =>
	!s.blocked &&
	s.level >= REFERRAL_MIN_LEVEL &&
	s.playSeconds >= REFERRAL_MIN_PLAY_SECONDS;

/* --------------------------------- settle --------------------------------- */

/** Paid referrals of a referrer (old rows included), in total and since `since`. */
async function paidCounts(
	referrerSteamId: string,
	since: Date,
	session?: Session
) {
	const opts = session ? { session } : {};
	const total = await ReferralModel.countDocuments(
		{ referrerSteamId, status: PAID },
		opts
	);
	const recent = await ReferralModel.countDocuments(
		{
			$or: [
				{ paidAt: { $gte: since }, status: "paid" },
				{ createdAt: { $gte: since }, status: null },
			],
			referrerSteamId,
		},
		opts
	);
	return { recent, total };
}

const gems = (n: number) => n.toLocaleString("en-US");

/**
 * Pay both sides of one waiting referral, or close it as "capped" when the
 * referrer is over a cap. One transaction: the conditional flip is the
 * exactly-once guard, and the credit to the referrer's profile makes two
 * referrals of one referrer that qualify at the same moment conflict, so the
 * second one re-reads the counts (it cannot slip past the cap).
 */
async function payOrCap(
	row: ReferralRow,
	now: Date
): Promise<"paid" | "capped" | "none"> {
	return await withTransaction(async (session) => {
		const claimed = await ReferralModel.findOneAndUpdate(
			{ _id: row._id, status: "waiting" },
			{ $set: { paidAt: now, status: "paid" } },
			{ returnDocument: "after", session }
		).lean<ReferralRow>();
		if (!claimed) {
			return "none";
		}
		const { referredId, referrerId } = claimed;
		if (!(referredId && referrerId)) {
			// Aborts the flip: a row without both accounts can never be paid.
			throw new Error(`Referral ${String(claimed._id)} has no user ids`);
		}
		// Both counts include this row (it is "paid" inside the transaction).
		const { recent, total } = await paidCounts(
			claimed.referrerSteamId,
			new Date(now.getTime() - REFERRAL_CAP_WINDOW_MS),
			session
		);
		if (
			total > REFERRAL_MAX_PAID_TOTAL ||
			recent > REFERRAL_MAX_PAID_PER_30_DAYS
		) {
			await ReferralModel.updateOne(
				{ _id: claimed._id },
				{ $set: { closedAt: now, status: "capped" }, $unset: { paidAt: "" } },
				{ session }
			);
			await notify(
				{
					category: "support",
					href: "/referrals",
					message: `A player you referred reached the bar, but you already have ${REFERRAL_MAX_PAID_PER_30_DAYS} paid referrals in 30 days or ${REFERRAL_MAX_PAID_TOTAL} in total, so this one was recorded without a reward.`,
					recipientId: referrerId,
					senderId: referredId,
					title: "Referral not counted",
					type: "referral.capped",
				},
				session
			);
			return "capped";
		}
		const reward = claimed.rewardGems ?? REFERRAL_REWARD_GEMS;
		const ref = { id: claimed._id, type: "Referral" };
		await credit(referrerId, "gems", reward, {
			reason: "referral.referrer",
			ref,
			session,
		});
		await credit(referredId, "gems", reward, {
			reason: "referral.referred",
			ref,
			session,
		});
		await notify(
			{
				category: "support",
				href: "/referrals",
				message: `A player you referred reached level ${REFERRAL_MIN_LEVEL} and ${REFERRAL_MIN_PLAY_SECONDS / 3600} hours of play. You both received ${gems(reward)} gems.`,
				recipientId: referrerId,
				senderId: referredId,
				title: "Referral Reward",
				type: "referral.reward",
			},
			session
		);
		await notify(
			{
				category: "support",
				href: "/referrals",
				message: `You reached level ${REFERRAL_MIN_LEVEL} and ${REFERRAL_MIN_PLAY_SECONDS / 3600} hours of play. You and the player who referred you received ${gems(reward)} gems each.`,
				recipientId: referredId,
				senderId: referrerId,
				title: "Referral Reward",
				type: "referral.reward",
			},
			session
		);
		return "paid";
	});
}

/** Decide one waiting row: pay, cap, expire or leave it waiting. */
async function settleRow(
	row: ReferralRow,
	standing: Standing | undefined,
	now: Date
): Promise<"paid" | "closed" | "waiting"> {
	if (row.status !== "waiting") {
		return "waiting";
	}
	const payable = Boolean(row.referredId && row.referrerId);
	if (payable && standing && reachedBar(standing)) {
		const outcome = await payOrCap(row, now);
		if (outcome === "paid") {
			return "paid";
		}
		return outcome === "capped" ? "closed" : "waiting";
	}
	if (now.getTime() > referralDeadline(row.createdAt).getTime()) {
		const expired = await ReferralModel.updateOne(
			{ _id: row._id, status: "waiting" },
			{ $set: { closedAt: now, status: "expired" } }
		);
		return expired.modifiedCount === 1 ? "closed" : "waiting";
	}
	return "waiting";
}

async function settleRows(
	rows: ReferralRow[],
	now: Date,
	signal?: AbortSignal
): Promise<ReferralCheckResult> {
	const result: ReferralCheckResult = { checked: 0, closed: 0, paid: 0 };
	if (rows.length === 0) {
		return result;
	}
	const standings = await loadStandings(rows);
	for (const row of rows) {
		if (signal?.aborted) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction per referral, in order
		const outcome = await settleRow(row, standings.get(String(row._id)), now);
		result.checked += 1;
		if (outcome === "paid") {
			result.paid += 1;
		} else if (outcome === "closed") {
			result.closed += 1;
		}
	}
	return result;
}

/** The caller's waiting referrals, either side (a visit of the page). */
export async function checkReferralsOf(
	steamId: string,
	now = new Date()
): Promise<ReferralCheckResult> {
	const rows = await ReferralModel.find({
		$or: [{ referrerSteamId: steamId }, { referredSteamId: steamId }],
		status: "waiting",
	})
		.sort({ createdAt: 1, _id: 1 })
		.limit(100)
		.lean<ReferralRow[]>();
	return await settleRows(rows, now);
}

/** Every waiting referral, oldest first (the `core-referral-rewards` job). */
export async function sweepReferrals(
	now = new Date(),
	{ batch = 200, signal }: { batch?: number; signal?: AbortSignal } = {}
): Promise<ReferralCheckResult> {
	const totals: ReferralCheckResult = { checked: 0, closed: 0, paid: 0 };
	let after: { createdAt: Date; id: ObjectId } | null = null;
	for (;;) {
		const page: Record<string, unknown> = after
			? {
					$or: [
						{ createdAt: { $gt: after.createdAt } },
						{ _id: { $gt: after.id }, createdAt: after.createdAt },
					],
				}
			: {};
		// biome-ignore lint/performance/noAwaitInLoops: keyset pages, one after the other; a page is settled before the next one is read
		const rows = await ReferralModel.find({ ...page, status: "waiting" })
			.sort({ createdAt: 1, _id: 1 })
			.limit(batch)
			.lean<ReferralRow[]>();
		const part = await settleRows(rows, now, signal);
		totals.checked += part.checked;
		totals.closed += part.closed;
		totals.paid += part.paid;
		const last = rows.at(-1);
		if (!last || rows.length < batch || signal?.aborted) {
			return totals;
		}
		after = { createdAt: last.createdAt, id: last._id };
	}
}

/* ---------------------------------- views --------------------------------- */

const NOTES: Partial<Record<ReferralState, string>> = {
	capped: `Not counted: you already had ${REFERRAL_MAX_PAID_PER_30_DAYS} paid referrals in 30 days or ${REFERRAL_MAX_PAID_TOTAL} in total.`,
	expired: `Not counted: level ${REFERRAL_MIN_LEVEL} and ${REFERRAL_MIN_PLAY_SECONDS / 3600} hours of play were not reached within ${REFERRAL_QUALIFY_DAYS} days.`,
};

type UserHit = ReturnType<typeof toUserHit>;

function toItem(
	row: ReferralRow,
	user: UserHit | null,
	standing: Standing | undefined
): ReferralItem {
	const state = referralStateOf(row);
	const paidAt = row.paidAt ?? (row.status ? null : row.createdAt);
	return {
		createdAt: createdIsoOf(row),
		deadline:
			state === "waiting"
				? referralDeadline(row.createdAt).toISOString()
				: null,
		id: String(row._id),
		legacyId: typeof row.legacyId === "number" ? row.legacyId : null,
		note: NOTES[state] ?? null,
		paidAt: state === "paid" && paidAt ? paidAt.toISOString() : null,
		progress:
			state === "waiting" && standing
				? {
						level: standing.level,
						minLevel: standing.minLevel,
						minPlaySeconds: standing.minPlaySeconds,
						playSeconds: standing.playSeconds,
					}
				: null,
		rewardGems: row.rewardGems ?? REFERRAL_REWARD_GEMS,
		state,
		user,
	};
}

const USER_FIELDS = {
	avatar: 1,
	flair: 1,
	legacyId: 1,
	name: 1,
	nameColor: 1,
	score: 1,
	steamId: 1,
	userId: 1,
	username: 1,
} as const;

/** GET /api/core/referrals: the caller's referrals with their state and totals. */
export async function referralsOverview(
	viewer: { code: string; steamId: string },
	now = new Date()
): Promise<ReferralsOverview> {
	const since = new Date(now.getTime() - REFERRAL_CAP_WINDOW_MS);
	const [rows, invitedBy, byState, counts] = await Promise.all([
		ReferralModel.find({ referrerSteamId: viewer.steamId })
			.sort({ createdAt: -1 })
			.limit(500)
			.lean<ReferralRow[]>(),
		ReferralModel.findOne({
			referredSteamId: viewer.steamId,
		}).lean<ReferralRow>(),
		ReferralModel.aggregate<{
			_id: ReferralState;
			count: number;
			gems: number;
		}>([
			{ $match: { referrerSteamId: viewer.steamId } },
			{
				$group: {
					_id: { $ifNull: ["$status", "paid"] },
					count: { $sum: 1 },
					gems: { $sum: { $ifNull: ["$rewardGems", REFERRAL_REWARD_GEMS] } },
				},
			},
		]),
		paidCounts(viewer.steamId, since),
	]);
	const waiting = [...rows, ...(invitedBy ? [invitedBy] : [])].filter(
		(r) => r.status === "waiting"
	);
	const [standings, users] = await Promise.all([
		loadStandings(waiting),
		ProfileModel.find(
			{
				steamId: {
					$in: [
						...rows.map((r) => r.referredSteamId),
						...(invitedBy ? [invitedBy.referrerSteamId] : []),
					],
				},
			},
			USER_FIELDS
		).lean(),
	]);
	const bySteam = new Map(users.map((u) => [u.steamId, toUserHit(u)]));
	const of = (state: ReferralState) =>
		byState.find((s) => s._id === state) ?? { count: 0, gems: 0 };
	return {
		claimWindowMs: REFERRAL_RULES.claimWindowMs,
		code: viewer.code,
		invitedBy: invitedBy
			? toItem(
					invitedBy,
					bySteam.get(invitedBy.referrerSteamId) ?? null,
					standings.get(String(invitedBy._id))
				)
			: null,
		items: rows.map((r) =>
			toItem(
				r,
				bySteam.get(r.referredSteamId) ?? null,
				standings.get(String(r._id))
			)
		),
		rewardGems: REFERRAL_RULES.rewardGems,
		rules: REFERRAL_RULES,
		totals: {
			gemsEarned: of("paid").gems,
			notCounted: of("capped").count + of("expired").count,
			paid: of("paid").count,
			paidLast30Days: counts.recent,
			waiting: of("waiting").count,
		},
	};
}

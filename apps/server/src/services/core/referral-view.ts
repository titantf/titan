// What the players see of their referrals: the website's /referrals page and the
// `!invite` menu. Paying them is in ./referral-rewards.
import type {
	ReferralItem,
	ReferralState,
	ReferralsOverview,
} from "@hype/contracts/referrals";
import { ProfileModel, REFERRAL_REWARD_GEMS, ReferralModel } from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";

import { UNUSUAL_PROFILE_FIELD } from "../flair/ref";
import {
	loadStandings,
	paidCounts,
	type ReferralRow,
	type Standing,
} from "./referral-rewards";
import {
	REFERRAL_CAP_WINDOW_MS,
	REFERRAL_MAX_PAID_PER_30_DAYS,
	REFERRAL_MAX_PAID_TOTAL,
	REFERRAL_MIN_LEVEL,
	REFERRAL_MIN_PLAY_SECONDS,
	REFERRAL_QUALIFY_DAYS,
	referralDeadline,
} from "./referral-rules";
import { referralRules } from "./referral-window";
import { toUserHit } from "./search";

/** A row without a status was paid when it was created (before the gate). */
const referralStateOf = (row: Pick<ReferralRow, "status">) =>
	(row.status ?? "paid") as ReferralState;

/** The caps are the inviter's, so `inviter` is "you" only on their own list. */
const notesFor = (
	inviter: "the player who invited you" | "you"
): Partial<Record<ReferralState, string>> => ({
	capped: `Not counted: ${inviter} already had ${REFERRAL_MAX_PAID_PER_30_DAYS} paid referrals in 30 days or ${REFERRAL_MAX_PAID_TOTAL} in total.`,
	expired: `Not counted: level ${REFERRAL_MIN_LEVEL} and ${REFERRAL_MIN_PLAY_SECONDS / 3600} hours of play were not reached within ${REFERRAL_QUALIFY_DAYS} days.`,
});
const INVITER_NOTES = notesFor("you");
const INVITED_NOTES = notesFor("the player who invited you");

type UserHit = ReturnType<typeof toUserHit>;

function toItem(
	row: ReferralRow,
	user: UserHit | null,
	standing: Standing | undefined,
	notes: typeof INVITER_NOTES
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
		note: notes[state] ?? null,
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
	plusUntil: 1,
	score: 1,
	steamId: 1,
	[UNUSUAL_PROFILE_FIELD]: 1,
	userId: 1,
	username: 1,
} as const;

/** GET /api/core/referrals: the caller's referrals with their state and totals. */
export async function referralsOverview(
	viewer: { code: string; steamId: string },
	now = new Date()
): Promise<ReferralsOverview> {
	const since = new Date(now.getTime() - REFERRAL_CAP_WINDOW_MS);
	const [rows, own, byState, counts, rules] = await Promise.all([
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
		referralRules(),
	]);
	// A reopened row names nobody: the viewer can name another player.
	const reopened = own?.status === "reopened" ? own : null;
	const invitedBy = reopened ? null : own;
	const again = reopened ? referralDeadline(reopened.createdAt) : null;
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
		claimWindowMs: rules.claimWindowMs,
		code: viewer.code,
		invitedBy: invitedBy
			? toItem(
					invitedBy,
					bySteam.get(invitedBy.referrerSteamId) ?? null,
					standings.get(String(invitedBy._id)),
					INVITED_NOTES
				)
			: null,
		items: rows.map((r) =>
			toItem(
				r,
				bySteam.get(r.referredSteamId) ?? null,
				standings.get(String(r._id)),
				INVITER_NOTES
			)
		),
		nameAgainUntil: again && again > now ? again.toISOString() : null,
		rewardGems: rules.rewardGems,
		rules,
		totals: {
			gemsEarned: of("paid").gems,
			notCounted: of("capped").count + of("expired").count,
			paid: of("paid").count,
			paidLast30Days: counts.recent,
			waiting: of("waiting").count,
		},
	};
}

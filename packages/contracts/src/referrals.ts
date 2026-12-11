// Referrals (GET /api/core/referrals, POST /api/core/referrals/check|claim):
// response shapes shared by the API server and the web app (types only).
import type { UserHit } from "./core";

/** The rules as numbers, so the page and the docs quote the server. */
export interface ReferralRules {
	/** A new account may claim a referral this long after it was created. */
	claimWindowMs: number;
	/** At most this many paid referrals per referrer in any 30 days. */
	maxPaidPer30Days: number;
	/** At most this many paid referrals per referrer in total. */
	maxPaidTotal: number;
	/** Level the referred account must reach. */
	minLevel: number;
	/** Seconds the referred account must play on Titan servers (not idle). */
	minPlaySeconds: number;
	/** Days the referred account has to reach the bar. */
	qualifyDays: number;
	/** Gems paid to each side. */
	rewardGems: number;
}

/**
 * `waiting`: the referred account has not reached the bar yet.
 * `paid`: both sides received the reward.
 * `capped` / `expired`: recorded, nothing paid (see `ReferralItem.note`).
 */
export type ReferralState = "waiting" | "paid" | "capped" | "expired";

export interface ReferralProgress {
	level: number;
	minLevel: number;
	minPlaySeconds: number;
	playSeconds: number;
}

export interface ReferralItem {
	createdAt: string;
	/** A waiting referral stops counting after this time. */
	deadline: string | null;
	id: string;
	legacyId: number | null;
	/** Plain reason of a referral that was not counted. */
	note: string | null;
	paidAt: string | null;
	/** Only while waiting. */
	progress: ReferralProgress | null;
	rewardGems: number;
	state: ReferralState;
	/** The other player: the referred one in `items`, the referrer in `invitedBy`. */
	user: UserHit | null;
}

/** GET /api/core/referrals. */
export interface ReferralsOverview {
	/** @deprecated use `rules.claimWindowMs` (kept for old clients). */
	claimWindowMs: number;
	code: string;
	/** The viewer's own referral (who invited them), if any. */
	invitedBy: ReferralItem | null;
	items: ReferralItem[];
	/** @deprecated use `rules.rewardGems` (kept for old clients). */
	rewardGems: number;
	rules: ReferralRules;
	totals: {
		gemsEarned: number;
		notCounted: number;
		paid: number;
		/** Paid referrals in the last 30 days (counts toward `maxPaidPer30Days`). */
		paidLast30Days: number;
		waiting: number;
	};
}

/** POST /api/core/referrals/check. */
export interface ReferralCheckResult {
	/** Referrals looked at (the caller's waiting ones, either side). */
	checked: number;
	/** Referrals closed without a reward (cap or deadline). */
	closed: number;
	/** Referrals paid by this call. */
	paid: number;
}

// The referral rules as constants. The page, the docs
// (apps/fumadocs/content/docs/economy/referrals.mdx, pinned by
// docs-parity.test.ts) and the tests read them from here.
import type { ReferralRules } from "@hype/contracts/referrals";
import { REFERRAL_REWARD_GEMS } from "@hype/db";

/**
 * Legacy: the `ref` cookie lived 3 hours and the referral was recorded only
 * while the Titan account was being created. A new account may therefore
 * claim a referral only within this window after its profile was created.
 */
export const REFERRAL_CLAIM_WINDOW_MS = 3 * 60 * 60 * 1000;

/**
 * The bar a referred account must reach before anyone is paid: level 5 is
 * 5,000 XP on the level curve (`LEVEL_CURVE`: one level per 1,000 XP), and
 * two hours of play that the idle detector did not flag. Both together take
 * an evening of real play, which a throwaway account does not put in.
 */
export const REFERRAL_MIN_LEVEL = 5;
export const REFERRAL_MIN_PLAY_SECONDS = 2 * 60 * 60;

/**
 * Days the referred account has to reach the bar. Play time is read from the
 * daily buckets (`GamePlaytimeDay`, kept 40 days), so the window has to be
 * shorter than that; it also bounds what the reward job looks at.
 */
export const REFERRAL_QUALIFY_DAYS = 30;

/** Paid referrals per referrer: in any 30 days, and in total (legacy rows count). */
export const REFERRAL_MAX_PAID_PER_30_DAYS = 5;
export const REFERRAL_MAX_PAID_TOTAL = 25;
export const REFERRAL_CAP_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export const REFERRAL_RULES: ReferralRules = {
	claimWindowMs: REFERRAL_CLAIM_WINDOW_MS,
	maxPaidPer30Days: REFERRAL_MAX_PAID_PER_30_DAYS,
	maxPaidTotal: REFERRAL_MAX_PAID_TOTAL,
	minLevel: REFERRAL_MIN_LEVEL,
	minPlaySeconds: REFERRAL_MIN_PLAY_SECONDS,
	qualifyDays: REFERRAL_QUALIFY_DAYS,
	rewardGems: REFERRAL_REWARD_GEMS,
};

/** When a waiting referral stops counting. */
export const referralDeadline = (createdAt: Date): Date =>
	new Date(createdAt.getTime() + REFERRAL_QUALIFY_DAYS * 24 * 60 * 60 * 1000);

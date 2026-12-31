// Referrals (legacy referrals.php + the referral branch of steamauth.php).
// A claim only records the referral; the reward is paid later, once, when the
// referred account reached the bar (services/core/referral-rewards.ts).
import type {
	ReferralCheckResult,
	ReferralsOverview,
} from "@hype/contracts/referrals";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentProfile,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { referralInvite } from "../../services/core/referral-invite";
import { checkReferralsOf } from "../../services/core/referral-rewards";
import { referralsOverview } from "../../services/core/referral-view";
import { referralRules } from "../../services/core/referral-window";
import { claimReferral, referralCodeOf } from "../../services/core/referrals";
import { referralInviteSchema, referralRulesSchema } from "./referral-schemas";

/** A SteamID64 or an old user number. */
const codeParam = z.object({ code: z.string().regex(/^\d{1,17}$/) });

export const referralsRoutes = new Hono<AppEnv>()
	/**
	 * GET /api/core/referrals → { code, rules, totals, invitedBy, items: [{ id,
	 * state, progress, user, … }] } (+ the old `rewardGems` / `claimWindowMs`).
	 */
	.get("/", requireUser, async (c) => {
		const profile = currentProfile(c);
		const body: ReferralsOverview = await referralsOverview({
			code: referralCodeOf(profile),
			steamId: profile.steamId,
		});
		return c.json(body);
	})
	/** GET /api/core/referrals/rules: the reward and its rules, for visitors. */
	.get(
		"/rules",
		describe({
			response: referralRulesSchema,
			summary: "The referral reward and its rules",
			tags: ["core"],
		}),
		async (c) => c.json(await referralRules())
	)
	/** GET /api/core/referrals/invite/:code: the page behind an invite link. */
	.get(
		"/invite/:code",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: referralInviteSchema,
			summary: "Who invites, and the server they are on now",
			tags: ["core"],
		}),
		rateLimit({ key: "core.referral-invite", max: 60, windowMs: 60_000 }),
		validate("param", codeParam),
		async (c) => c.json(await referralInvite(c.req.valid("param").code))
	)
	/**
	 * POST /api/core/referrals/check — look at the caller's waiting referrals
	 * (either side) now instead of waiting for the job: pays the ones that
	 * reached the bar, closes the ones past their deadline. Safe to repeat:
	 * a referral leaves "waiting" once.
	 */
	.post(
		"/check",
		describe({
			response: z.object({
				checked: z.number().int(),
				closed: z.number().int(),
				paid: z.number().int(),
			}),
			summary: "Settle the caller's waiting referrals",
			tags: ["core"],
		}),
		requireUser,
		rateLimit({ key: "core.referral-check", max: 10, windowMs: 60_000 }),
		idempotent({ required: false }),
		async (c) => {
			const body: ReferralCheckResult = await checkReferralsOf(
				currentProfile(c).steamId
			);
			return c.json(body);
		}
	)
	/** POST /api/core/referrals/claim { code }: new players only; records a waiting referral. */
	.post(
		"/claim",
		requireUser,
		rateLimit({ key: "core.referral-claim", max: 5, windowMs: 60 * 60_000 }),
		// Retried claims replay the original result instead of ALREADY_REFERRED;
		// the unique Referral.referredSteamId index stays the exactly-once guard.
		idempotent(),
		validate("json", z.object({ code: z.string().trim().min(1).max(32) })),
		async (c) => {
			const user = currentUser(c);
			// ReferralError is a DomainError: the global onError renders its code
			// (ALREADY_REFERRED, NOT_NEW_ACCOUNT, INVALID_CODE, SELF_REFERRAL,
			// REFERRER_FULL).
			const result = await claimReferral({
				code: c.req.valid("json").code,
				userId: user.id,
			});
			return c.json(result);
		}
	);

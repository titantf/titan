// Who may still say who invited them (#2090): a player whose first game on our
// servers is at most `referralClaimDays` old (a server setting, 7 by default),
// or who has not played yet. Any older play record, those of the old site and
// servers included, makes a player "not new". So does an older welcome boost,
// the one record that stays when an account is deleted. Who already named a
// player that then deleted their account can name another one (#5713).
import { REFERRAL_CLAIM_DAYS_DEFAULT } from "@hype/contracts/referral-claim";
import type { ReferralRules } from "@hype/contracts/referrals";
import {
	ReferralModel,
	SERVERS_CONFIG_KEY,
	ServersConfigModel,
	WelcomeBoostModel,
} from "@hype/db";

import { type HistoryPlayer, playHistory } from "../welcome-boost/history";
import { openAgain } from "./referral-reopen";
import { REFERRAL_RULES } from "./referral-rules";

const DAY_MS = 86_400_000;

async function claimWindowMs(): Promise<number> {
	const doc = await ServersConfigModel.findOne(
		{ key: SERVERS_CONFIG_KEY },
		{ referralClaimDays: 1 }
	).lean<{ referralClaimDays?: number } | null>();
	return (doc?.referralClaimDays ?? REFERRAL_CLAIM_DAYS_DEFAULT) * DAY_MS;
}

/** The rules with the time to claim as it is set now. */
export async function referralRules(): Promise<ReferralRules> {
	return { ...REFERRAL_RULES, claimWindowMs: await claimWindowMs() };
}

/** Is this player new enough to say who invited them? */
export async function mayClaimReferral(
	player: HistoryPlayer,
	now = new Date()
): Promise<boolean> {
	if (await ReferralModel.exists(openAgain(player.steamId, now))) {
		return true;
	}
	const before = new Date(now.getTime() - (await claimWindowMs()));
	const { older } = await playHistory(player, { before });
	if (older) {
		return false;
	}
	// Deleting an account removes its games and its referral. Without this, the
	// same Steam account could come back and be paid as a new player again.
	const wasHere = await WelcomeBoostModel.exists({
		$or: [{ kind: "returning" }, { startsAt: { $lt: before } }],
		steamId: player.steamId,
	});
	return wasHere === null;
}

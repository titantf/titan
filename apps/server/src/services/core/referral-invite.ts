// GET /api/core/referrals/invite/:code (#2090): what an invite link shows to
// anyone, signed in or not. Who invites, the reward, and the server they play
// on now, as far as their privacy settings show that to everyone (#4912).
import type {
	ReferralInvite,
	ReferralInviteServer,
} from "@hype/contracts/referrals";
import { GamePresenceModel, type mongoose } from "@hype/db";

import { notFound } from "../../lib/errors";
import { cleanHostname, prettyMapName } from "../servers/format";
import { serverConnectUrl } from "../servers/live";
import { liveRowOf } from "../servers/live-state/read";
import { referralRules } from "./referral-window";
import { findReferrer, referralCodeOf } from "./referrals";
import { toUserHit } from "./search";
import { shownName } from "./user-cards";

/** The listed server this player is on; null for none, or one with a password. */
async function serverOf(steamId: string): Promise<ReferralInviteServer | null> {
	const visit = await GamePresenceModel.findOne(
		{ endedAt: null, steamId },
		{ serverId: 1 }
	)
		.sort({ startedAt: -1 })
		.lean<{ serverId: mongoose.Types.ObjectId } | null>();
	if (!visit) {
		return null;
	}
	const id = String(visit.serverId);
	const [connectUrl, live] = await Promise.all([
		serverConnectUrl(id),
		liveRowOf(visit.serverId),
	]);
	return connectUrl && live && !live.locked
		? {
				connectUrl,
				hostname: cleanHostname(live.hostname),
				id,
				mapName: prettyMapName(live.map),
				players: live.players,
				slots: live.slots,
			}
		: null;
}

export async function referralInvite(code: string): Promise<ReferralInvite> {
	const referrer = await findReferrer(code);
	if (!referrer) {
		throw notFound("No player has this invite code");
	}
	const [rules, server] = await Promise.all([
		referralRules(),
		referrer.settings?.privateProfile ? null : serverOf(referrer.steamId),
	]);
	return {
		code: referralCodeOf(referrer),
		// The page and its share text take the name as plain text.
		player: { ...toUserHit(referrer), name: shownName(referrer.name) },
		rules,
		server,
	};
}

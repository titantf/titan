// A player's Titan 3 ID card (#967): their number (order of first Titan 3
// activity, @hype/db/lib/member-numbers), its finish, name and role. Public
// on every profile; a private profile hides only the date. A player without
// an activity since the launch has no number yet and no date (never the
// account's creation date).
import { plainPlayerName } from "@hype/contracts/colour-codes";
import {
	type MemberCardResponse,
	memberFinish,
} from "@hype/contracts/member-card";
import { UserModel } from "@hype/db";
import { memberTotal, titan3ActivityAt } from "@hype/db/lib/member-numbers";

import { isPlusActive, USER_BADGE_LABELS, userBadge } from "../core/user-cards";
import { isUndercover } from "./badge-choices";
import { loadProfileDoc } from "./profiles";

export async function memberCardOf(
	steamId: string
): Promise<MemberCardResponse> {
	const profile = await loadProfileDoc(steamId);
	const [user, total] = await Promise.all([
		UserModel.findById(profile.userId)
			.select({ name: 1, role: 1, titan3FirstSeenAt: 1, titan3Number: 1 })
			.lean(),
		memberTotal(),
	]);
	const firstAt = titan3ActivityAt(user?.titan3FirstSeenAt);
	const number =
		typeof user?.titan3Number === "number" && firstAt
			? user.titan3Number
			: null;
	// The card is the same for every viewer, so undercover staff (#1242) have no
	// staff role on it.
	const badge = userBadge(
		isUndercover(profile) ? null : user?.role,
		isPlusActive(profile.plusUntil)
	);
	const hidden = Boolean(profile.settings?.privateProfile);
	return {
		finish: number === null ? null : memberFinish(number),
		firstPlayedAt:
			number === null || hidden || !firstAt ? null : firstAt.toISOString(),
		name: plainPlayerName(profile.name || user?.name) || "Unknown",
		number,
		role: badge ? USER_BADGE_LABELS[badge] : "Player",
		steamId: profile.steamId,
		total: Math.max(total, number ?? 0),
	};
}

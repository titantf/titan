// The region owner's benefit: more XP in game while holding the title.
//
// Registered with the reward kernel next to economy's boosts
// (`registerXpBoostProvider`, services/game/economy/index.ts). The kernel
// multiplies what every provider returns, so this one is applied on top of
// the others: the owner earns REGION_OWNER_XP_BOOST_PCT percent more on every
// boosted award, whatever else is in force. Like every other boost it leaves
// the rewards that are granted without boosts alone (`UNBOOSTED_REASONS`).
//
// There is no cap on the sum of boosts on main. The limits that exist are
// kept: the per-reason daily plausibility caps clamp the BASE amount before
// any boost, and the server budget (`xpOut`) counts the XP after all boosts,
// this one included.
//
// The holder is read from the cached list of current holders (30 seconds,
// cleared by an award and by a staff revoke), so the boost ends with the
// title: when the week is over, or when staff takes it away.
import { REGION_OWNER_XP_BOOST_PCT } from "@hype/contracts/titles-catalog";

import type { XpBoostInput } from "../game/core/rewards";
import { UNBOOSTED_REASONS } from "../game/economy/boosts";

import { titleXpBoostPctOf } from "./holders";

export {
	REGION_OWNER_BOOST_NAME,
	REGION_OWNER_XP_BOOST_PCT,
} from "@hype/contracts/titles-catalog";

/** Never more than the catalogue's number, whatever a stored row says. */
const capped = (pct: number): number =>
	Math.min(Math.max(0, pct), REGION_OWNER_XP_BOOST_PCT);

/** The kernel boost provider: 1.15 for a region owner, 1 for everybody else. */
export async function regionOwnerXpBoost(input: XpBoostInput): Promise<number> {
	if (UNBOOSTED_REASONS.has(input.reason)) {
		return 1;
	}
	const pct = capped(
		await titleXpBoostPctOf(input.userId, input.ctx.receivedAt)
	);
	return 1 + pct / 100;
}

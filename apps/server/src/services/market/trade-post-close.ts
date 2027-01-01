// How a trade post closes. On its own, so that ./guild-post-exits (which
// services/guilds/guards imports) needs nothing else of the market.
import type { TradePostCloseReason } from "@hype/contracts/trade-post-limits";

/** The update that closes an open post and frees its slot. */
export const closeUpdate = (
	reason: TradePostCloseReason,
	now: Date,
	extra: Record<string, unknown> = {}
) => ({
	$set: { closedAt: now, closedReason: reason, status: "closed", ...extra },
	$unset: { slot: 1 },
});

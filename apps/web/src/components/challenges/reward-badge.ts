import { compactNumber } from "@hype/contracts/number-format";

import type { RewardView } from "./types";

/** XP, Gems and Credits: an amount, not a number of things. */
export const isAmount = (reward: Pick<RewardView, "type">): boolean =>
	reward.type === "Display";

/**
 * How many a reward gives, on the corner of its picture ("x3"): null for a
 * single item. An amount (XP, Gems, Credits) has none either, because the
 * words beside the picture already say "1,000 XP" (titan#1553). `amount`
 * keeps it for a picture that stands without words.
 */
export const rewardBadge = (
	reward: Pick<RewardView, "quantity" | "type">,
	amount = false
): string | null =>
	reward.quantity > 1 && (amount || !isAmount(reward))
		? `x${compactNumber(reward.quantity)}`
		: null;

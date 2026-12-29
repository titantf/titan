// What a player's next rebirth needs and which badges they have (#675). What a
// confirm does is `planRebirth`, shared with the website.
import {
	REBIRTH_BADGES,
	type RebirthBadge,
	rebirthRule,
} from "@hype/contracts/rebirth";

import { xpForLevel } from "../core/level";

export { planRebirth } from "@hype/contracts/rebirth-plan";

/** The next rebirth: its number, its level, and the XP it needs and uses. */
export function nextRebirth(count: number) {
	const { boost, level } = rebirthRule(count + 1);
	return { boost, level, number: count + 1, xp: xpForLevel(level) };
}

/** Every badge, with the time of the confirm that reached its number. */
export const rebirthBadges = (
	rows: readonly { at: Date; from: number; to: number }[]
): RebirthBadge[] =>
	REBIRTH_BADGES.map((rebirths) => ({
		earnedAt:
			rows
				.find((r) => r.from < rebirths && rebirths <= r.to)
				?.at.toISOString() ?? null,
		rebirths,
	}));

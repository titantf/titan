/**
 * The numbers of a rebirth (#675, #4587), pure: what the XP since the last
 * rebirth pays for. The API decides with it and the website shows the same
 * result before the confirm. The game mirrors it (`Rebirth_Plan` in
 * titan-economy/pure.sp). Imports only files without zod.
 */
import { calculateLevel, xpForLevel } from "./level-curve";
import {
	REBIRTH_BADGES,
	type RebirthPlan,
	rebirthBoost,
	rebirthRule,
} from "./rebirth";

/**
 * The rebirths `xp` pays for, one after the other and at most `times`: each
 * needs its level and uses the XP of that level; what is left counts for the
 * next one. Null when the level of the next rebirth is not reached.
 */
export function planRebirth(
	count: number,
	xp: number,
	times = Number.POSITIVE_INFINITY
): RebirthPlan | null {
	let to = count;
	let spentXp = 0;
	let rule = rebirthRule(to + 1);
	while (to - count < times && calculateLevel(xp - spentXp) >= rule.level) {
		spentXp += xpForLevel(rule.level);
		to += 1;
		rule = rebirthRule(to + 1);
	}
	return to === count
		? null
		: {
				boost: rebirthBoost(to),
				chests: to - count,
				levelAfter: calculateLevel(xp - spentXp),
				spentXp,
				to,
			};
}

/** The badges that going from `from` to `to` rebirths earns. */
export const rebirthBadgesEarned = (from: number, to: number): number[] =>
	REBIRTH_BADGES.filter((rebirths) => from < rebirths && rebirths <= to);

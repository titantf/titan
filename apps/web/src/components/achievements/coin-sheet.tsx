import { fullNumber } from "@hype/contracts/number-format";

import {
	type BadgeSheet,
	percentBetween,
} from "@/components/badges/badge-sheet";
import type { BadgeSheetRequest } from "@/components/badges/badge-window-store";

import {
	ACHIEVEMENTS,
	type AchievementState,
	achievementState,
	COIN_METALS,
	taskText,
} from "./catalog";
import { AchievementCoin } from "./coin";

// An achievement in the badge window (#1430): its coin large, what each of
// the four metals asks for, and how far the player is from the next.

/** The plural ending of a unit's first word: "lotteries", "likes given". */
const PLURAL = /(ies|s)\b/;

function counted(value: number, unit: string): string {
	if (unit === "level") {
		return `level ${fullNumber(value)}`;
	}
	const word =
		value === 1
			? unit.replace(PLURAL, (end) => (end === "ies" ? "y" : ""))
			: unit;
	return `${fullNumber(value)} ${word}`;
}

function coinSheet(state: AchievementState, who: string): BadgeSheet {
	const { achievement, next, tier, value } = state;
	const missing = next === null ? 0 : next - value;
	return {
		current: tier,
		next:
			next === null
				? "The top coin."
				: `${fullNumber(missing)} more for ${COIN_METALS[tier + 1]?.name}.`,
		note: "One achievement, four coins. Each asks for more than the one before.",
		percent:
			next === null
				? null
				: percentBetween(
						Math.max(value, achievement.goals[tier] ?? 0),
						achievement.goals[tier] ?? 0,
						next
					),
		standing: counted(value, achievement.unit),
		steps: COIN_METALS.map((metal, index) => {
			const task = taskText(achievement, achievement.goals[index] ?? 0);
			return {
				art: (size) => (
					<span aria-hidden="true">
						<AchievementCoin
							achievement={achievement}
							size={size}
							tier={index}
						/>
					</span>
				),
				earned: index <= tier,
				how: `${task}.`,
				key: metal.id,
				lines: [task],
				name: metal.name,
			};
		}),
		title: achievement.name,
		toGo: next === null ? null : `${fullNumber(missing)} to go`,
		who,
	};
}

/**
 * What a press on an achievement's coin opens; null for an unknown id. `kept`:
 * the tier the player has, also when `value` is below its goal.
 */
export function coinRequest(
	id: string,
	value: number,
	who: string,
	kept?: number
): BadgeSheetRequest | null {
	const achievement = ACHIEVEMENTS.find((a) => a.id === id);
	return achievement
		? {
				hint: "show its four coins",
				kind: "achievement",
				sheet: () => coinSheet(achievementState(achievement, value, kept), who),
			}
		: null;
}

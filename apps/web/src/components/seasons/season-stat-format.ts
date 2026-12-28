// How the season boards show their values (#472): counts like every other
// board ("1,204", "12.3K"), time played in hours with one decimal.
import { compactNumber } from "@hype/contracts/number-format";
import {
	SEASON_XP_BOARD,
	type SeasonBoardStat,
	type SeasonStatKey,
	seasonStatDef,
} from "@hype/contracts/progression-season-stats";

const SECONDS_PER_HOUR = 3600;

const oneDecimal = new Intl.NumberFormat("en-US", {
	maximumFractionDigits: 1,
	minimumFractionDigits: 1,
});

/**
 * Time played (kept in seconds) in hours with one decimal: "12.5". Cut
 * toward zero like the other short numbers, so it never shows more than
 * was played.
 */
export const formatHours = (seconds: number): string =>
	oneDecimal.format(Math.trunc(seconds / (SECONDS_PER_HOUR / 10)) / 10);

/** A board value without its unit: "1,204", "12.3K", "12.5" (hours). */
export function seasonValueText(stat: SeasonBoardStat, value: number): string {
	return stat === "timePlayed"
		? formatHours(value)
		: compactNumber(Math.floor(value));
}

/** A board value with its unit: "4,500 XP", "1,204 kills", "1 kill", "12.5 hours". */
export function seasonValueLabel(stat: SeasonBoardStat, value: number): string {
	const text = seasonValueText(stat, value);
	if (stat === SEASON_XP_BOARD) {
		return `${text} XP`;
	}
	const { unit } = seasonStatDef(stat);
	const one = text === "1" || text === "1.0";
	return `${text} ${one && unit.endsWith("s") ? unit.slice(0, -1) : unit}`;
}

/**
 * A stat's name inside a sentence: "kills", "damage dealt". ÜberCharge is a
 * name and keeps its capital.
 */
export function seasonStatPhrase(stat: SeasonStatKey): string {
	const { label } = seasonStatDef(stat);
	return label.startsWith("Über")
		? label
		: `${label.charAt(0).toLowerCase()}${label.slice(1)}`;
}

/** What the podium says it ranks by ("Top three by kills"). */
export const seasonMetricLabel = (stat: SeasonBoardStat): string =>
	stat === SEASON_XP_BOARD ? "season XP" : seasonStatPhrase(stat);

/**
 * The empty table's line. A country's board is about that country, and a
 * season that is over has nothing left to play for.
 */
export function seasonEmptyLine(
	stat: SeasonBoardStat,
	{ country = false, over = false }: { country?: boolean; over?: boolean } = {}
): string {
	const xp = stat === SEASON_XP_BOARD;
	const what = xp ? "season XP" : seasonStatPhrase(stat);
	const who = country ? "No one from this country" : "No one";
	if (over) {
		return `${who} ${xp ? "earned" : "had"} ${what} in this season.`;
	}
	if (xp) {
		return country
			? `${who} has season XP yet.`
			: "No season XP yet. Play on any server to get on the board.";
	}
	return `${who} has ${what} this season yet.`;
}

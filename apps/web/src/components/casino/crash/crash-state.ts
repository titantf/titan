// What the crash page works out by itself (#155), without React: the text in
// the two fields, why a bet cannot be placed, and the line of the climb.
import {
	CRASH_MIN_AUTO,
	CRASH_START,
	CRASH_TOP,
	type CrashTable,
	crashLimitError,
	crashMultiplierAt,
	crashText,
} from "@hype/contracts/crash-rules";

const COINS_RE = /^\d{1,7}$/;
const MULTIPLIER_RE = /^(\d{1,3})(?:[.,](\d{1,2}))?x?$/i;

/** "2.5", "2,50" and "2.5x" as 250 hundredths; null when it is no multiplier. */
export function parseMultiplier(text: string): number | null {
	const found = MULTIPLIER_RE.exec(text.trim());
	if (!found) {
		return null;
	}
	const [, whole = "", part = ""] = found;
	const multiplier = Number(whole) * 100 + Number(part.padEnd(2, "0"));
	return multiplier >= CRASH_MIN_AUTO && multiplier <= CRASH_TOP
		? multiplier
		: null;
}

/** What the player asks for, or why it cannot be placed. */
export type BetForm =
	{ auto: number | null; coins: number; error: null } | { error: string };

/** Reads the two fields. An empty automatic cash-out means: only by hand. */
export function readBet({
	autoText,
	balance,
	coinsText,
	table,
}: {
	autoText: string;
	/** Null while it is not known. */
	balance: number | null;
	coinsText: string;
	table: CrashTable;
}): BetForm {
	const typed = coinsText.trim();
	if (!COINS_RE.test(typed)) {
		return { error: "Enter how many lucky coins you bet." };
	}
	const coins = Number(typed);
	const limit = crashLimitError(table, coins);
	if (limit) {
		return { error: limit };
	}
	if (balance !== null && coins > balance) {
		return { error: "You do not have enough lucky coins for that." };
	}
	if (autoText.trim() === "") {
		return { auto: null, coins, error: null };
	}
	const auto = parseMultiplier(autoText);
	if (auto === null) {
		const from = crashText(CRASH_MIN_AUTO);
		return {
			error: `Cash out at a number from ${from} to ${crashText(CRASH_TOP)}, or leave it empty.`,
		};
	}
	return { auto, coins, error: null };
}

/** The size of the drawing; the page stretches it. */
export const CLIMB_WIDTH = 320;
export const CLIMB_HEIGHT = 160;
/** The drawing is this wide at first; later the whole flight fits in it. */
const FIRST_MS = 8000;
const STEPS = 40;

/** The line of the climb, `ms` after the takeoff, as an SVG path. */
export function climbPath(ms: number): string {
	const flown = Math.max(0, ms);
	const width = Math.max(FIRST_MS, flown);
	const height = Math.max(CRASH_START, crashMultiplierAt(flown) - CRASH_START);
	const points = Array.from({ length: STEPS + 1 }, (_, step) => {
		const at = (flown * step) / STEPS;
		const x = (at / width) * CLIMB_WIDTH;
		const up = (crashMultiplierAt(at) - CRASH_START) / height;
		return `${x.toFixed(1)} ${(CLIMB_HEIGHT * (1 - up)).toFixed(1)}`;
	});
	return `M${points.join(" L")}`;
}

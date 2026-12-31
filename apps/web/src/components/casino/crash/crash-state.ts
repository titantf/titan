// What the crash page works out by itself (#155), without React: the text in
// the two fields, why a bet cannot be placed, and what the stage draws.
import type { CrashView } from "@hype/contracts/crash";
import {
	CRASH_MIN_AUTO,
	CRASH_START,
	CRASH_TOP,
	type CrashTable,
	crashLimitError,
	crashMultiplierAt,
	crashText,
	crashTimeOf,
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

/** The last crash stays on the stage until this long before the takeoff. */
const BOARDING_MS = 5000;
/** Dots for other players on the curve; more would only be a thick line. */
const MOST_OTHERS = 12;
const TOP_MS = crashTimeOf(CRASH_TOP);

/** How fast the drawing climbs: the logarithm of the growth in a second. */
export const CRASH_RATE = Math.log(CRASH_TOP / CRASH_START) / (TOP_MS / 1000);

/** When the next plane rolls onto the runway; null while no clock runs. */
export const boardingAt = (startsAt: string | null): string | null =>
	startsAt === null
		? null
		: new Date(Date.parse(startsAt) - BOARDING_MS).toISOString();

/** What the stage shows. Multipliers are hundredths, as everywhere. */
export interface Flight {
	/** Where the viewer got out of this round. */
	cashed: number | null;
	/** Where other players got out, each number once. */
	others: number[];
	phase: "crashed" | "flying" | "parked";
	/** The round the picture is about: after a crash still the last one. */
	round: number;
	/** The place of the plane, in seconds after the takeoff. */
	seconds: number;
	/** The number to read. */
	shown: number;
	/** The viewer's automatic cash-out, while it is still ahead. */
	target: number | null;
}

function runningFlight(
	{ mine, round }: Pick<CrashView, "mine" | "round">,
	ms: number,
	still: boolean
): Flight {
	const cashed = mine?.cashout ?? null;
	const flown = Math.min(TOP_MS, Math.max(0, ms));
	// Standing still means one step a second. This browser may be a moment
	// behind the server, but never before the viewer's own cash-out.
	const stepped = still ? Math.floor(flown / 1000) * 1000 : flown;
	const at = Math.max(stepped, cashed === null ? 0 : crashTimeOf(cashed));
	const others = new Set<number>();
	for (const { cashout } of round.players) {
		if (cashout !== null && cashout !== cashed && others.size < MOST_OTHERS) {
			others.add(cashout);
		}
	}
	return {
		cashed,
		others: [...others],
		phase: "flying",
		round: round.number,
		seconds: at / 1000,
		shown: crashMultiplierAt(flown),
		target: cashed === null ? (mine?.auto ?? null) : null,
	};
}

/**
 * The server's answer as a picture. While a round runs, no answer says where it
 * crashes, so the plane just flies on; the crash comes with the next round.
 */
export function flightOf({
	boarding,
	flying,
	ms,
	still = false,
	view: { last, mine, mineLast, round },
}: {
	/** The next round takes off in a moment. */
	boarding: boolean;
	flying: boolean;
	/** Since the takeoff, by the server's clock. */
	ms: number;
	/** The viewer wants no moving pictures. */
	still?: boolean;
	view: Pick<CrashView, "last" | "mine" | "mineLast" | "round">;
}): Flight {
	if (flying) {
		return runningFlight({ mine, round }, ms, still);
	}
	const [newest] = last;
	if (newest === undefined || boarding) {
		return {
			cashed: null,
			others: [],
			phase: "parked",
			round: round.number,
			seconds: 0,
			shown: CRASH_START,
			target: mine?.auto ?? null,
		};
	}
	return {
		cashed: mineLast?.number === newest.number ? mineLast.cashout : null,
		others: [],
		phase: "crashed",
		round: newest.number,
		seconds: crashTimeOf(newest.crash) / 1000,
		shown: newest.crash,
		target: null,
	};
}

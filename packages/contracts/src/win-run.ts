/**
 * Win runs (titantf/titan#213): a player starts a run, every win raises what
 * it pays, and the run is over after `lossLimit` losses. It pays once, when it
 * ends, what its number of wins is worth. The rules, the rewards and the words
 * the game and the website share. Zod free: client bundles import it.
 */
import { countWord, prizeText } from "./win-run-text";

export const WIN_RUN = {
	/** This many losses end a run. */
	lossLimit: 3,
	mission: {
		/** Lost waves in one mission that make it a loss. */
		lostWaves: 3,
		/** Players who were not away. */
		minPlayers: 2,
		/** Fighting time: its won waves. */
		minSeconds: 300,
	},
	round: {
		/** Real players on each team who played long enough. */
		minPerTeam: 4,
		minSeconds: 120,
		/** Share of the round a player has to play on one team for it to count. */
		minShare: 0.5,
	},
	/** Runs per player and UTC week, which also caps what a week can pay. */
	runsPerWeek: 3,
} as const;

/** Which games count, in the words of the website and the game menu. */
export const WIN_RUN_RULES: readonly string[] = [
	`A round counts when it lasts ${WIN_RUN.round.minSeconds / 60} minutes or more, ${WIN_RUN.round.minPerTeam} players on each team play it, and you play at least half of it on one team.`,
	`An MvM mission counts with ${WIN_RUN.mission.minPlayers} players or more and ${WIN_RUN.mission.minSeconds / 60} minutes of fighting, unless too short for full rewards. Losing ${WIN_RUN.mission.lostWaves} waves is a loss.`,
	"If you leave a round, go away or change teams, you can still lose it, but not win it.",
	"Slender Fortress, Idle servers, bots and duels do not count.",
];

export interface WinRunPrize {
	/** Tier of a chest, or null. */
	chest: "Rare" | null;
	gems: number;
	/** Exactly this much: no boost raises it. */
	xp: number;
}

/** What a run pays that ends with 1, 2, 3 ... wins. The last one ends it. */
export const WIN_RUN_LADDER: readonly WinRunPrize[] = [
	{ chest: null, gems: 0, xp: 100 },
	{ chest: null, gems: 0, xp: 250 },
	{ chest: null, gems: 10, xp: 500 },
	{ chest: null, gems: 15, xp: 800 },
	{ chest: null, gems: 25, xp: 1200 },
	{ chest: null, gems: 35, xp: 1700 },
	{ chest: null, gems: 50, xp: 2300 },
	{ chest: null, gems: 70, xp: 3000 },
	{ chest: null, gems: 95, xp: 4000 },
	{ chest: "Rare", gems: 125, xp: 5000 },
];

/** A run with this many wins is complete. */
export const WIN_RUN_TOP = WIN_RUN_LADDER.length;

/** Null without a win. */
export const winRunPrize = (wins: number): WinRunPrize | null =>
	WIN_RUN_LADDER[Math.min(wins, WIN_RUN_TOP) - 1] ?? null;

export const WIN_RUN_GAMES = ["round", "mission"] as const;
export type WinRunGame = (typeof WIN_RUN_GAMES)[number];

/** Why a run is over: too many losses, every win, or the player ended it. */
export const WIN_RUN_ENDS = ["losses", "top", "stopped"] as const;
export type WinRunEnd = (typeof WIN_RUN_ENDS)[number];

export interface WinRunScore {
	losses: number;
	wins: number;
}

/** The run after one more game; `end` is null while it goes on. */
export function winRunAfter(
	{ losses, wins }: WinRunScore,
	won: boolean
): WinRunScore & { end: WinRunEnd | null } {
	const after = won ? { losses, wins: wins + 1 } : { losses: losses + 1, wins };
	if (after.wins >= WIN_RUN_TOP) {
		return { ...after, end: "top" };
	}
	return { ...after, end: after.losses >= WIN_RUN.lossLimit ? "losses" : null };
}

export const winRunLossesLeft = (losses: number): number =>
	Math.max(0, WIN_RUN.lossLimit - losses);

/** "4 wins, 2 losses left". */
export const winRunScoreText = ({ losses, wins }: WinRunScore): string =>
	`${countWord(wins, "win", "wins")}, ${countWord(winRunLossesLeft(losses), "loss", "losses")} left`;

/** "You got 800 XP and 15 gems." `paid` is null when the run paid nothing. */
export const winRunPaidText = (paid: WinRunPrize | null): string =>
	paid ? `You got ${prizeText(paid)}.` : "No reward this time.";

/** The one line in the chat after a game that counted. */
export function winRunLine(
	run: WinRunScore & { end: WinRunEnd | null; paid: WinRunPrize | null },
	won: boolean
): string {
	if (run.end === "top") {
		return `Win run complete with ${countWord(run.wins, "win", "wins")}! ${winRunPaidText(run.paid)}`;
	}
	if (run.end) {
		return `Win run over with ${countWord(run.wins, "win", "wins")}. ${winRunPaidText(run.paid)}`;
	}
	const next = winRunPrize(run.wins + 1);
	const told = `Win run: ${won ? "won" : "lost"}. ${winRunScoreText(run)}.`;
	return next ? `${told} Next reward: ${prizeText(next)}.` : told;
}

// The three daily games as the page describes them. The rules themselves
// are in ./rules; the words here must say the same thing.
import { TRIES } from "./rules/locker-match";
import { CHECKPOINTS, SIGN_MAX, SIGN_MIN } from "./rules/payload-push";
import { REWARD_TIERS } from "./rules/rewards";
import type { GameId } from "./types";

export interface GameInfo {
	/** What decides the result: said plainly on the card. */
	decides: string;
	id: GameId;
	name: string;
	/** One line for the card. */
	pitch: string;
	/** The rules, shown before the coin goes in. */
	rules: string[];
	/** How long a play takes. */
	time: string;
}

export const GAMES: Record<GameId, GameInfo> = {
	"locker-match": {
		decides: "Memory",
		id: "locker-match",
		name: "Locker Match",
		pitch: "Eight resupply lockers hide four pairs. Find them.",
		rules: [
			"A try opens two lockers. A pair stays open.",
			"A miss stays open until your next pick, so you can take a good look.",
			`You have ${TRIES} tries. With a good memory that is always enough.`,
		],
		time: "About 40 s",
	},
	"payload-push": {
		decides: "Luck and nerve",
		id: "payload-push",
		name: "Payload Push",
		pitch: "Call the next sign higher or lower to keep the cart rolling.",
		rules: [
			`Every checkpoint has a sign with a number from ${SIGN_MIN} to ${SIGN_MAX}.`,
			"Say if the next sign is higher or lower. The same number counts as right.",
			`A wrong call stops the cart. ${CHECKPOINTS} right calls reach the end of the line.`,
		],
		time: "About 30 s",
	},
	"supply-drop": {
		decides: "Luck",
		id: "supply-drop",
		name: "Supply Drop",
		pitch: "Three crates came down. Pick one and keep what is inside.",
		rules: [
			"One crate has a small haul, one a good haul and one a big haul.",
			"Pick one. Then all three open, so you see what the others held.",
		],
		time: "About 10 s",
	},
};

/** The most gems a game can pay in one play. */
export const topGems = (game: GameId): number =>
	REWARD_TIERS[game].at(-1)?.gems[1] ?? 0;

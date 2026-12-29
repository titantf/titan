// Who may take a player job, decided from facts the caller loads. The accept
// event and the web detail page (./game.ts `takeBlockers`) and the contract
// board (./board.ts) ask the same rules, so the board never offers a job the
// accept refuses (#1270).
import { PLAYER_CONTRACT_LIMITS as L } from "@hype/contracts/player-contracts";

export interface TakeBlock {
	/** Empty: the player may take the job. */
	code: string;
	reasons: string[];
}

export interface TakeFacts {
	/** The author is banned or has a trade ban: nothing they offer moves. */
	authorBlocked: boolean;
	/** Why the player's standing keeps them out (no profile: one reason). */
	gates: readonly string[];
	/** Payouts from the job's author to the player in the rolling window, and the runs of that author they hold. */
	paid: number;
	/** The player already has a run of this job (any status). */
	taken: boolean;
}

/** The gate reason of a player with no game profile. */
export const NO_PROFILE = "Profile not found.";

/** Facts that block nothing: the own-job check needs none. */
export const NO_FACTS: TakeFacts = {
	authorBlocked: false,
	gates: [],
	paid: 0,
	taken: false,
};

/** The author, by user id or by steam id (an alt on the same account). */
export const isOwnJob = (
	job: { authorId: unknown; authorSteamId: string },
	player: { steamId: string; userId: unknown }
): boolean =>
	String(job.authorId) === String(player.userId) ||
	job.authorSteamId === player.steamId;

/**
 * A job anyone may take at `now`: live and not ended, the filter the accept
 * holds the job with. An offer left behind by any other job is not takeable.
 */
export const jobIsOpen = (
	job: { endsAt?: Date | null; status?: string | null },
	now: Date
): boolean =>
	job.status === "live" &&
	job.endsAt instanceof Date &&
	job.endsAt.getTime() > now.getTime();

/** Why the player may not take the job (code "": they may), first rule first. */
export function takeBlockOf(
	job: { authorId: unknown; authorSteamId: string },
	player: { steamId: string; userId: unknown },
	facts: TakeFacts
): TakeBlock {
	if (isOwnJob(job, player)) {
		return {
			code: "OWN_CONTRACT",
			reasons: ["You cannot take your own contract."],
		};
	}
	if (facts.gates.length > 0) {
		return { code: "NOT_ELIGIBLE", reasons: [...facts.gates] };
	}
	if (facts.authorBlocked) {
		return {
			code: "AUTHOR_BLOCKED",
			reasons: ["The author of this contract cannot trade right now."],
		};
	}
	if (facts.taken) {
		return {
			code: "ALREADY_TAKEN",
			reasons: ["You already took this contract. Each player gets one run."],
		};
	}
	if (facts.paid >= L.payoutsPerCompleterPerAuthor) {
		return {
			code: "AUTHOR_PAYOUT_LIMIT",
			reasons: [
				`One author can pay you for ${L.payoutsPerCompleterPerAuthor} contracts in ${L.payoutWindowDays} days. The ones you hold count too.`,
			],
		};
	}
	return { code: "", reasons: [] };
}

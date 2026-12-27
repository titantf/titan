// Domain contract: casino — owned by the casino domain (ARCHITECTURE.md §15.2).
//
// Casino, bounties and minigames (§13 "casino", §16 rows 150–162, I3):
// - jackpot: `casino.jackpot.deposit` escrows a deposit into the server's open
//   round; `casino.jackpot.draw` (server-scoped) picks the winner weighted by
//   deposit with a provably-fair roll and pays the whole pot;
//   `casino.jackpot.refund` (server-scoped, queued) refunds a round nobody
//   joined, whose only entrant left, or every open round after a restart;
// - duels (coinflip, betrayal rock-paper-scissors): `casino.duel.create`
//   escrows the challenger's stake, `casino.duel.accept` escrows the
//   opponent's and the server settles (flip / sealed choices) atomically,
//   `casino.duel.cancel` refunds (withdraw, expiry, cancel);
// - towers: `casino.towers.start` (15 Lucky Coins), `step` (the server owns the
//   ladder: bomb layout from a committed seed), `cashout` (credits by the rows
//   cleared, TOWERS_PAY);
// - bounties: `casino.bounty.place` (escrow) and `casino.bounty.claim` (the
//   killer collects every open bounty on the victim);
// - `minigames.target.win`: target elimination, $1–20 per winner (kernel);
// - `casino.mapEnd` (server-scoped, not immediate): refunds open jackpot
//   deposits and unfinished tower runs and cancels open duels (legacy
//   `core.sp:1196,1205`); `session.end` refunds the leaver's tower run and
//   cancels their duels; the `game-casino-expire` job is the crash fallback.
//
// The jackpot, duels and towers are played with Lucky Coins only (#1770). The
// `...Cents` fields beside the coin fields are the credit stakes from before:
// a new one is refused with STAKES_CLOSED, a game opened with one still ends
// or is refunded in credits.
//
// Every type is class `casino` (official servers only by default). Duel and
// bounty transfers count against the server's `p2pTransfersCents` budget, and
// counterparties must be present on the same server (`referencedPlayers`).
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { SteamId64 } from "../common";
import { LIMITS } from "../envelope/limits";
import { defineEvent, defineSection } from "../registry";
import {
	BountyPlacePayload,
	BountyPlaceResult,
	BountySectionSchema,
} from "./casino/bounties";
import {
	DuelAcceptPayload,
	DuelAcceptResult,
	DuelCancelPayload,
	DuelCancelResult,
	DuelCreatePayload,
	DuelCreateResult,
} from "./casino/duel";
import {
	JackpotDepositPayload,
	JackpotDepositResult,
	JackpotDrawPayload,
	JackpotDrawResult,
} from "./casino/jackpot";
import { Coins } from "./casino/shared";
import {
	TowersCashoutPayload,
	TowersCashoutResult,
	TowersStartPayload,
	TowersStartResult,
	TowersStepPayload,
	TowersStepResult,
} from "./casino/towers";
import { BountyClaimPayload, BountyClaimResult } from "./casino-bounty";
import { JackpotRefund } from "./casino-jackpot";

export {
	BountiesTopEntry,
	BountiesTopPage,
	BountiesTopQuery,
	BountyPlacePayload,
	BountyPlaceResult,
	type BountySection,
	BountySectionSchema,
} from "./casino/bounties";
export {
	COIN_SIDES,
	DUEL_ACCEPT_GRACE_SECONDS,
	DUEL_CANCEL_REASONS,
	DUEL_EXPIRE_SECONDS,
	DUEL_GAMES,
	DuelAcceptPayload,
	DuelAcceptResult,
	DuelCancelPayload,
	DuelCancelResult,
	DuelChoice,
	DuelCreatePayload,
	DuelCreateResult,
	type DuelGame,
	RPS_CHOICES,
	type RpsChoice,
	rpsOutcome,
} from "./casino/duel";
export {
	JACKPOT_COUNTDOWN_SECONDS,
	JACKPOT_MAX_ENTRANTS,
	JACKPOT_MIN_ENTRANTS,
	JackpotCurrent,
	JackpotDepositPayload,
	JackpotDepositResult,
	JackpotDrawPayload,
	JackpotDrawResult,
} from "./casino/jackpot";
export { CASINO_COINS_MAX, CASINO_LIMITS, FairProof } from "./casino/shared";
export {
	TowersCashoutPayload,
	TowersCashoutResult,
	TowersRowReveal,
	TowersStartPayload,
	TowersStartResult,
	TowersStepPayload,
	TowersStepResult,
} from "./casino/towers";

/** Domain key. */
export const casinoDomain = "casino" as const;

/** Target elimination pays each winner a random $1.00 – $20.00 (legacy target/function.sp). */
export const TARGET_REWARD_CENTS = { max: 2000, min: 100 } as const;
/** Max winners of one target elimination (one team). */
export const TARGET_MAX_WINNERS = 50;
/** At most one target elimination payout per server in this window. */
export const TARGET_COOLDOWN_SECONDS = 120;

/** Escrow with no settlement this long after its last event is refunded by `game-casino-expire`. */
export const CASINO_ESCROW_TIMEOUT_SECONDS = 2 * 3600;

export const casinoJackpotDeposit = defineEvent({
	class: "casino",
	description:
		"Put Lucky Coins into this server's jackpot round (legacy casino/jackpot.sp, row 156; coins only since #1770, credits are STAKES_CLOSED). The coins are held until the draw (NOT_ENOUGH_LUCKY_COINS); the round is created by its first deposit. One deposit per player and round (ALREADY_ENTERED), at most 32 entrants (ROUND_FULL), only while the round is open (ROUND_CLOSED).",
	domain: "casino",
	emitters: ["titan-casino"],
	immediate: true,
	limits: { perPlayerPerMinute: 10, perServerPerMinute: 120 },
	payload: JackpotDepositPayload,
	result: JackpotDepositResult,
	type: "casino.jackpot.deposit",
});

export const casinoJackpotDraw = defineEvent({
	class: "casino",
	description:
		"Close the round and pay the pot (legacy Jackpot_GetWinner, row 157). Server-scoped, emitted by the plugin when the 15 s countdown ends. The server draws the winner weighted by deposit with a provably-fair roll (sha256 of the server seed was committed when the round opened) and pays the whole pot, every Lucky Coin of it. Needs 2 entrants (NOT_ENOUGH_ENTRANTS); a closed round is ROUND_CLOSED.",
	domain: "casino",
	emitters: ["titan-casino"],
	immediate: true,
	limits: { perServerPerMinute: 20 },
	payload: JackpotDrawPayload,
	result: JackpotDrawResult,
	serverScoped: true,
	type: "casino.jackpot.draw",
});

export const casinoDuelCreate = defineEvent({
	class: "casino",
	description:
		"Challenge a player on this server to a coinflip or betrayal rock-paper-scissors duel (legacy casino/coinflip.sp + rps.sp, rows 158–160). The challenger's Lucky Coins are held (NOT_ENOUGH_LUCKY_COINS; 0 is a free game, credits are STAKES_CLOSED since #1770); the choice stays sealed until settlement. The opponent must be present on the same server (NOT_PRESENT), not yourself (CANNOT_TARGET_SELF), and neither player may have another open duel (ALREADY_IN_DUEL, OPPONENT_BUSY).",
	domain: "casino",
	emitters: ["titan-casino"],
	immediate: true,
	limits: { perPlayerPerMinute: 10, perServerPerMinute: 120 },
	payload: DuelCreatePayload,
	referencedPlayers: (p) => [p.opponentSteamId],
	result: DuelCreateResult,
	type: "casino.duel.create",
});

export const casinoDuelAccept = defineEvent({
	class: "casino",
	description:
		"The opponent accepts with a choice: the server takes the same number of Lucky Coins from the opponent (NOT_ENOUGH_LUCKY_COINS) and settles atomically — coinflip with a fair flip (the challenger wins when the coin shows their side), rps from both sealed choices (draw refunds both). The winner receives both stakes, with no cut. Only the named opponent (NOT_OPPONENT), within 30 s (+grace) of the challenge (DUEL_EXPIRED), while open (DUEL_CLOSED), with a valid choice (INVALID_CHOICE).",
	domain: "casino",
	emitters: ["titan-casino"],
	immediate: true,
	limits: { perPlayerPerMinute: 20, perServerPerMinute: 120 },
	payload: DuelAcceptPayload,
	referencedPlayers: (p) => [p.challengerSteamId],
	result: DuelAcceptResult,
	type: "casino.duel.accept",
});

export const casinoDuelCancel = defineEvent({
	class: "casino",
	description:
		'Cancel an open duel and refund the challenger\'s stake: the opponent ran away ("withdraw"), the 30 s invitation expired ("expired") or the challenger replaced it ("cancelled"). Either participant may cancel (NOT_PARTICIPANT); a settled or cancelled duel is DUEL_CLOSED.',
	domain: "casino",
	emitters: ["titan-casino"],
	immediate: true,
	limits: { perPlayerPerMinute: 20, perServerPerMinute: 120 },
	maxLatencyMs: LIMITS.defaultMaxLatencyMs,
	payload: DuelCancelPayload,
	result: DuelCancelResult,
	type: "casino.duel.cancel",
});

export const casinoTowersStart = defineEvent({
	class: "casino",
	description:
		'Start a towers run (legacy casino/tower.sp, rows 161–162) for 15 Lucky Coins and nothing else (NOT_ENOUGH_LUCKY_COINS; a credit stake is STAKES_CLOSED since #1770). The difficulty sets the height and the credits each row pays (`payouts`); the bomb layout is derived from a server seed committed now. Starting again cancels the player\'s unfinished run and gives its coins back (legacy "previous game session has been cancelled").',
	domain: "casino",
	emitters: ["titan-casino"],
	immediate: true,
	limits: { perPlayerPerMinute: 10, perServerPerMinute: 120 },
	payload: TowersStartPayload,
	result: TowersStartResult,
	type: "casino.towers.start",
});

export const casinoTowersStep = defineEvent({
	class: "casino",
	description:
		"Climb one row by picking a staircase. Easy/medium: the bomb column loses; hard: only the one safe column survives. A loss ends the run (the coins are gone); clearing the last row cashes out automatically at the top amount. RUN_NOT_ACTIVE when the run already ended, INVALID_COLUMN for a column the difficulty does not have.",
	domain: "casino",
	emitters: ["titan-casino"],
	immediate: true,
	limits: { perPlayerPerMinute: 60, perServerPerMinute: 600 },
	payload: TowersStepPayload,
	result: TowersStepResult,
	type: "casino.towers.step",
});

export const casinoTowersCashout = defineEvent({
	class: "casino",
	description:
		"Leave with the credits of the rows cleared (credits out). Before the first row it pays nothing and gives the 15 Lucky Coins back. RUN_NOT_ACTIVE when the run already ended.",
	domain: "casino",
	emitters: ["titan-casino"],
	immediate: true,
	limits: { perPlayerPerMinute: 20, perServerPerMinute: 300 },
	payload: TowersCashoutPayload,
	result: TowersCashoutResult,
	type: "casino.towers.cashout",
});

export const casinoBountyPlace = defineEvent({
	class: "casino",
	description:
		"Place a credit bounty on a player present on this server (legacy bounty/function.sp:232/243, rows 151–152). The amount is debited into escrow (INSUFFICIENT_FUNDS) together with the GameBounty row in one transaction and counts as a player-to-player transfer. Not on yourself (CANNOT_TARGET_SELF).",
	domain: "casino",
	emitters: ["titan-bounty"],
	immediate: true,
	limits: { perPlayerPerMinute: 10, perServerPerMinute: 120 },
	payload: BountyPlacePayload,
	referencedPlayers: (p) => [p.targetSteamId],
	result: BountyPlaceResult,
	type: "casino.bounty.place",
});

// The claim payload and result (with the victim's head, #52): casino-bounty.ts.
export const casinoBountyClaim = defineEvent({
	class: "casino",
	description:
		"The killer collects every open bounty on the victim (legacy Client_ClaimBounty, rows 154–155; feign deaths are filtered by the plugin) and, when the plugin sends the victim's class and team, takes the victim's head as a trophy: that class's head in the cosmetics of the victim's last `players.look` for it, stored on the claimed bounties (`head`). Both players must be present on this server; the payout counts as a player-to-player transfer. NO_BOUNTY when nothing is open, CANNOT_TARGET_SELF for a suicide.",
	domain: "casino",
	emitters: ["titan-bounty"],
	immediate: true,
	limits: { perPlayerPerMinute: 30, perServerPerMinute: 300 },
	maxLatencyMs: LIMITS.defaultMaxLatencyMs,
	payload: BountyClaimPayload,
	referencedPlayers: (p) => [p.victimSteamId],
	result: BountyClaimResult,
	type: "casino.bounty.claim",
});

/* --------------------------------- minigames -------------------------------- */

export const TargetWinPayload = z
	.object({
		/** The player who eliminated the enemy target. */
		killerSteamId: SteamId64,
		/** Plugin-chosen key of this elimination round (unique per server). */
		roundKey: z.string().regex(/^[A-Za-z0-9_-]{6,64}$/, "Invalid roundKey"),
		/** The eliminated target. */
		victimSteamId: SteamId64,
		/** Human teammates of the killer (the killer included). */
		winners: z.array(SteamId64).min(1).max(TARGET_MAX_WINNERS),
	})
	.superRefine((p, issue) => {
		if (new Set(p.winners).size !== p.winners.length) {
			issue.addIssue({
				code: "custom",
				message: "Duplicate winner",
				path: ["winners"],
			});
		}
		if (!p.winners.includes(p.killerSteamId)) {
			issue.addIssue({
				code: "custom",
				message: "The killer must be a winner",
				path: ["winners"],
			});
		}
		if (p.winners.includes(p.victimSteamId)) {
			issue.addIssue({
				code: "custom",
				message: "The target cannot win",
				path: ["winners"],
			});
		}
	});
export type TargetWinPayload = z.infer<typeof TargetWinPayload>;

export const TargetWinResult = z.object({
	payouts: z.array(z.object({ cents: z.number().int(), steamId: SteamId64 })),
	totalCents: z.number().int(),
});
export type TargetWinResult = z.infer<typeof TargetWinResult>;

export const minigamesTargetWin = defineEvent({
	class: "casino",
	description:
		"Target elimination ended: the first team to kill the enemy target wins (legacy titan/target/function.sp). Server-scoped; the server rolls $1.00–$20.00 per winner and grants it through the reward kernel (credits out). Every winner, the killer and the target must be present; at most one payout per server per 2 minutes (RATE_LIMITED) and one per roundKey (ROUND_SETTLED).",
	domain: "casino",
	emitters: ["titan-minigames"],
	immediate: true,
	limits: { perServerPerMinute: 2 },
	payload: TargetWinPayload,
	referencedPlayers: (p) => [...p.winners, p.victimSteamId],
	result: TargetWinResult,
	serverScoped: true,
	type: "minigames.target.win",
});

/* ---------------------------------- map end --------------------------------- */

export const MapEndPayload = z.object({
	/**
	 * The casino plugin started: a new plugin picks up the open jackpot round
	 * again but knows no open tower or duel, so only those are given back (#2982).
	 */
	keepJackpot: z.boolean().optional(),
	map: z.string().max(64),
});
export type MapEndPayload = z.infer<typeof MapEndPayload>;

export const MapEndResult = z.object({
	duelsCancelled: z.number().int(),
	/** Each refunded jackpot entry (reason map_end), for the plugin's log and chat lines. */
	jackpot: z.array(JackpotRefund),
	jackpotRefunds: z.number().int(),
	refundedCents: z.number().int(),
	refundedCoins: Coins,
	towerRefunds: z.number().int(),
});
export type MapEndResult = z.infer<typeof MapEndResult>;

export const casinoMapEnd = defineEvent({
	class: "casino",
	description:
		"Map end on this server (legacy core.sp:1196,1205 / titan-core.sp:1163,1172): refunds every open jackpot deposit, gives back the Lucky Coins of unfinished tower runs and cancels open duels with refunds — only escrow created at or before the event. With `keepJackpot` (the plugin started) only the tower runs and duels. Server-scoped and not immediate (it must not expire).",
	domain: "casino",
	emitters: ["titan-casino"],
	limits: { perServerPerMinute: 10 },
	payload: MapEndPayload,
	result: MapEndResult,
	serverScoped: true,
	type: "casino.mapEnd",
});

export const bountySection = defineSection({
	description:
		"Open bounties on the player (legacy Client_CheckBounty, row 153): total reward and count. `bounty.openCents` is patched hot by place/claim.",
	domain: "casino",
	name: "bounty",
	schema: BountySectionSchema,
	visibility: "private",
});

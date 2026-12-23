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
// - towers: `casino.towers.start` (stake + 15 lucky coins), `step` (the server
//   owns the ladder: bomb layout from a committed seed), `cashout`;
// - bounties: `casino.bounty.place` (escrow) and `casino.bounty.claim` (the
//   killer collects every open bounty on the victim);
// - `minigames.target.win`: target elimination, $1–20 per winner (kernel);
// - `casino.mapEnd` (server-scoped, not immediate): refunds open jackpot
//   deposits and unfinished tower stakes and cancels open duels (legacy
//   `core.sp:1196,1205`); `session.end` refunds the leaver's tower stake and
//   cancels their duels; the `game-casino-expire` job is the crash fallback.
//
// Every type is class `casino` (official servers only by default). Duel and
// bounty transfers count against the server's `p2pTransfersCents` budget, and
// counterparties must be present on the same server (`referencedPlayers`).
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { ObjectIdString, SteamId64 } from "../common";
import { LIMITS } from "../envelope/limits";
import { defineEvent, defineSection } from "../registry";
import { BountyClaimPayload, BountyClaimResult } from "./casino-bounty";
import { JackpotRefund, JackpotRoundId } from "./casino-jackpot";

/** Domain key. */
export const casinoDomain = "casino" as const;

/* -------------------------------- constants -------------------------------- */

/** Betting ranges in cents (legacy casino/menu.sp rulesets + command checks). */
export const CASINO_LIMITS = {
	/** Bounty: $0.10 – $100,000 (bounty/function.sp Command_SetBounty). */
	bounty: { max: 10_000_000, min: 10 },
	/** Coinflip / RPS duels: $0 – $100,000 (Command_*_SetBet accepts 0). */
	duel: { max: 10_000_000, min: 0 },
	/** Jackpot deposit: $0.10 – $5,000 (jackpot.sp Command_Jackpot). */
	jackpot: { max: 500_000, min: 10 },
	/** Towers stake: $0.10 – $100 (tower.sp Command_Towers). */
	towers: { max: 10_000, min: 10 },
} as const;

/** A duel challenge expires after 30 s (legacy Timer_*Expire); accepts get a grace. */
export const DUEL_EXPIRE_SECONDS = 30;
/** Network / menu slack on top of the expiry for an accept. */
export const DUEL_ACCEPT_GRACE_SECONDS = 15;

/** Jackpot: at most 32 entrants per round (rulesets "Players: 2 - 32"). */
export const JACKPOT_MAX_ENTRANTS = 32;
/** Jackpot: at least 2 entrants before a draw (legacy timer starts at 2). */
export const JACKPOT_MIN_ENTRANTS = 2;
/** Jackpot countdown after the 2nd entrant (reset by every deposit). */
export const JACKPOT_COUNTDOWN_SECONDS = 15;

/** Towers costs 15 lucky coins per attempt (tower.sp). */
export const TOWERS_LUCKY_COINS = 15;

export const TOWERS_DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type TowersDifficulty = (typeof TOWERS_DIFFICULTIES)[number];

/**
 * Towers ladder rules (legacy titan/casino/{variable,tower}.sp):
 * - `columns`: staircases per row; `bombs`: bombs per row (easy 3/1, medium
 *   2/1, hard 3/2 — on hard only one staircase is safe);
 * - `multipliers`: payout multiplier in tenths after clearing row i+1
 *   (stake × multiplier; 0 rows cleared = ×1.0);
 * - `rows`: total rows by stake — the first `[maxStakeCents, rows]` whose
 *   bound is ≥ the stake.
 */
export const TOWERS_RULES: Readonly<
	Record<
		TowersDifficulty,
		{
			bombs: number;
			columns: number;
			multipliers: readonly number[];
			rows: readonly (readonly [number, number])[];
		}
	>
> = {
	easy: {
		bombs: 1,
		columns: 3,
		multipliers: [12, 14, 16, 18, 20, 22, 24, 26, 28, 30],
		rows: [
			[1000, 10],
			[2000, 8],
			[4000, 7],
			[6000, 6],
			[8000, 5],
			[10_000, 3],
		],
	},
	hard: {
		bombs: 2,
		columns: 3,
		multipliers: [14, 18, 22, 26, 30, 34, 38, 42, 46, 50],
		rows: [
			[100, 10],
			[300, 9],
			[500, 6],
			[1000, 5],
			[2500, 4],
			[10_000, 3],
		],
	},
	medium: {
		bombs: 1,
		columns: 2,
		multipliers: [13, 16, 19, 22, 25, 28, 31, 34, 37, 40],
		rows: [
			[300, 10],
			[500, 9],
			[1000, 8],
			[2000, 7],
			[4000, 6],
			[6000, 5],
			[8000, 4],
			[10_000, 3],
		],
	},
};

/** Rows of a tower for a stake (legacy Towers_Play{Easy,Medium,Hard}). */
export function towersRows(
	difficulty: TowersDifficulty,
	stakeCents: number
): number {
	const table = TOWERS_RULES[difficulty].rows;
	for (const [bound, rows] of table) {
		if (stakeCents <= bound) {
			return rows;
		}
	}
	return table.at(-1)?.[1] ?? 3;
}

/** Multiplier in tenths after `cleared` rows (0 → 10 = ×1.0). */
export function towersMultiplier(
	difficulty: TowersDifficulty,
	cleared: number
): number {
	if (cleared <= 0) {
		return 10;
	}
	const m = TOWERS_RULES[difficulty].multipliers;
	return m[Math.min(cleared, m.length) - 1] ?? 10;
}

/** stake × multiplier (tenths), rounded to whole cents. */
export const towersPayout = (stakeCents: number, multiplierTenths: number) =>
	Math.round((stakeCents * multiplierTenths) / 10);

/** Target elimination pays each winner a random $1.00 – $20.00 (legacy target/function.sp). */
export const TARGET_REWARD_CENTS = { max: 2000, min: 100 } as const;
/** Max winners of one target elimination (one team). */
export const TARGET_MAX_WINNERS = 50;
/** At most one target elimination payout per server in this window. */
export const TARGET_COOLDOWN_SECONDS = 120;

/** Escrow with no settlement this long after its last event is refunded by `game-casino-expire`. */
export const CASINO_ESCROW_TIMEOUT_SECONDS = 2 * 3600;

export const DUEL_GAMES = ["coinflip", "rps"] as const;
export type DuelGame = (typeof DUEL_GAMES)[number];
export const COIN_SIDES = ["heads", "tails"] as const;
export const RPS_CHOICES = ["rock", "paper", "scissors"] as const;
export type RpsChoice = (typeof RPS_CHOICES)[number];
export const DuelChoice = z.enum([...COIN_SIDES, ...RPS_CHOICES]);
export type DuelChoice = z.infer<typeof DuelChoice>;

/** Who wins an rps round: 1 = a, -1 = b, 0 = draw. */
export function rpsOutcome(a: RpsChoice, b: RpsChoice): -1 | 0 | 1 {
	if (a === b) {
		return 0;
	}
	const beats: Record<RpsChoice, RpsChoice> = {
		paper: "rock",
		rock: "scissors",
		scissors: "paper",
	};
	return beats[a] === b ? 1 : -1;
}

/* ------------------------------- shared shapes ------------------------------ */

const Balance = z.number().int();

/** Revealed seed of a provably-fair draw (sha256(serverSeed) was committed first). */
export const FairProof = z.object({
	clientSeed: z.string(),
	nonce: z.number().int(),
	serverSeed: z.string(),
	serverSeedHash: z.string(),
});
export type FairProof = z.infer<typeof FairProof>;

/* ---------------------------------- jackpot --------------------------------- */

export const JackpotDepositPayload = z.object({
	amountCents: z
		.number()
		.int()
		.min(CASINO_LIMITS.jackpot.min)
		.max(CASINO_LIMITS.jackpot.max),
	roundId: JackpotRoundId,
});
export type JackpotDepositPayload = z.infer<typeof JackpotDepositPayload>;

export const JackpotDepositResult = z.object({
	balanceCents: Balance,
	/** Chance of winning in basis points (1/100 %) at the time of the deposit. */
	chanceBp: z.number().int().min(0).max(10_000),
	depositCents: z.number().int(),
	entrants: z.number().int(),
	roundId: z.string(),
	/** The round was created by this deposit ("A new jackpot round has started"). */
	started: z.boolean(),
	totalCents: z.number().int(),
});
export type JackpotDepositResult = z.infer<typeof JackpotDepositResult>;

export const casinoJackpotDeposit = defineEvent({
	class: "casino",
	description:
		"Deposit credits into this server's jackpot round (legacy casino/jackpot.sp, row 156). The deposit is debited into escrow (INSUFFICIENT_FUNDS); the round is created by its first deposit. One deposit per player and round (ALREADY_ENTERED), at most 32 entrants (ROUND_FULL), only while the round is open (ROUND_CLOSED).",
	domain: "casino",
	emitters: ["titan-casino"],
	immediate: true,
	limits: { perPlayerPerMinute: 10, perServerPerMinute: 120 },
	payload: JackpotDepositPayload,
	result: JackpotDepositResult,
	type: "casino.jackpot.deposit",
});

export const JackpotDrawPayload = z.object({ roundId: JackpotRoundId });
export type JackpotDrawPayload = z.infer<typeof JackpotDrawPayload>;

export const JackpotDrawResult = z.object({
	/** Winner's chance in basis points. */
	chanceBp: z.number().int().min(0).max(10_000),
	entrants: z.number().int(),
	proof: FairProof,
	roundId: z.string(),
	totalCents: z.number().int(),
	winnerDepositCents: z.number().int(),
	winnerName: z.string(),
	winnerSteamId: SteamId64,
});
export type JackpotDrawResult = z.infer<typeof JackpotDrawResult>;

export const casinoJackpotDraw = defineEvent({
	class: "casino",
	description:
		"Close the round and pay the pot (legacy Jackpot_GetWinner, row 157). Server-scoped, emitted by the plugin when the 15 s countdown ends. The server draws the winner weighted by deposit with a provably-fair roll (sha256 of the server seed was committed when the round opened) and credits the whole pot; the transferred part counts as player-to-player. Needs 2 entrants (NOT_ENOUGH_ENTRANTS); a closed round is ROUND_CLOSED.",
	domain: "casino",
	emitters: ["titan-casino"],
	immediate: true,
	limits: { perServerPerMinute: 20 },
	payload: JackpotDrawPayload,
	result: JackpotDrawResult,
	serverScoped: true,
	type: "casino.jackpot.draw",
});

/* ----------------------------------- duels ---------------------------------- */

export const DuelCreatePayload = z
	.object({
		/** Rps only: the choice the challenger *claims* to have made (bluff, shown to the opponent). */
		claimedChoice: z.enum(RPS_CHOICES).optional(),
		/** Coinflip: heads | tails; rps: rock | paper | scissors (sealed until settlement). */
		choice: DuelChoice,
		game: z.enum(DUEL_GAMES),
		opponentSteamId: SteamId64,
		stakeCents: z
			.number()
			.int()
			.min(CASINO_LIMITS.duel.min)
			.max(CASINO_LIMITS.duel.max),
	})
	.superRefine((p, issue) => {
		const allowed: readonly string[] =
			p.game === "coinflip" ? COIN_SIDES : RPS_CHOICES;
		if (!allowed.includes(p.choice)) {
			issue.addIssue({
				code: "custom",
				message: `Invalid choice for ${p.game}`,
				path: ["choice"],
			});
		}
		if (p.game === "coinflip" && p.claimedChoice !== undefined) {
			issue.addIssue({
				code: "custom",
				message: "claimedChoice is rps only",
				path: ["claimedChoice"],
			});
		}
	});
export type DuelCreatePayload = z.infer<typeof DuelCreatePayload>;

export const DuelCreateResult = z.object({
	balanceCents: Balance,
	claimedChoice: z.enum(RPS_CHOICES).nullable(),
	duelId: ObjectIdString,
	/** Unix seconds after which the challenge can no longer be accepted. */
	expiresAt: z.number().int(),
	game: z.enum(DUEL_GAMES),
	opponentSteamId: SteamId64,
	stakeCents: z.number().int(),
});
export type DuelCreateResult = z.infer<typeof DuelCreateResult>;

export const casinoDuelCreate = defineEvent({
	class: "casino",
	description:
		"Challenge a player on this server to a coinflip or betrayal rock-paper-scissors duel (legacy casino/coinflip.sp + rps.sp, rows 158–160). The challenger's stake is escrowed; the choice stays sealed until settlement. The opponent must be present on the same server (NOT_PRESENT), not yourself (CANNOT_TARGET_SELF), and neither player may have another open duel (ALREADY_IN_DUEL, OPPONENT_BUSY).",
	domain: "casino",
	emitters: ["titan-casino"],
	immediate: true,
	limits: { perPlayerPerMinute: 10, perServerPerMinute: 120 },
	payload: DuelCreatePayload,
	referencedPlayers: (p) => [p.opponentSteamId],
	result: DuelCreateResult,
	type: "casino.duel.create",
});

export const DuelAcceptPayload = z.object({
	/** The challenger (must still be on the server). */
	challengerSteamId: SteamId64,
	choice: DuelChoice,
	duelId: ObjectIdString,
});
export type DuelAcceptPayload = z.infer<typeof DuelAcceptPayload>;

export const DuelAcceptResult = z.object({
	challengerChoice: DuelChoice,
	challengerSteamId: SteamId64,
	duelId: ObjectIdString,
	/** Coinflip: the side the coin landed on. */
	flip: z.enum(COIN_SIDES).nullable(),
	game: z.enum(DUEL_GAMES),
	opponentChoice: DuelChoice,
	opponentSteamId: SteamId64,
	outcome: z.enum(["challenger", "opponent", "draw"]),
	proof: FairProof.nullable(),
	stakeCents: z.number().int(),
	/** Null on a draw (both stakes refunded). */
	winnerSteamId: SteamId64.nullable(),
});
export type DuelAcceptResult = z.infer<typeof DuelAcceptResult>;

export const casinoDuelAccept = defineEvent({
	class: "casino",
	description:
		"The opponent accepts with a choice: the server escrows the opponent's stake and settles atomically — coinflip with a fair flip (the challenger wins when the coin shows their side), rps from both sealed choices (draw refunds both). The winner receives both stakes; the stake counts as a player-to-player transfer. Only the named opponent (NOT_OPPONENT), within 30 s (+grace) of the challenge (DUEL_EXPIRED), while open (DUEL_CLOSED), with a valid choice (INVALID_CHOICE).",
	domain: "casino",
	emitters: ["titan-casino"],
	immediate: true,
	limits: { perPlayerPerMinute: 20, perServerPerMinute: 120 },
	payload: DuelAcceptPayload,
	referencedPlayers: (p) => [p.challengerSteamId],
	result: DuelAcceptResult,
	type: "casino.duel.accept",
});

export const DUEL_CANCEL_REASONS = [
	"withdraw",
	"expired",
	"cancelled",
] as const;

export const DuelCancelPayload = z.object({
	duelId: ObjectIdString,
	reason: z.enum(DUEL_CANCEL_REASONS),
});
export type DuelCancelPayload = z.infer<typeof DuelCancelPayload>;

export const DuelCancelResult = z.object({
	challengerSteamId: SteamId64,
	duelId: ObjectIdString,
	game: z.enum(DUEL_GAMES),
	opponentSteamId: SteamId64,
	reason: z.enum(DUEL_CANCEL_REASONS),
	refundedCents: z.number().int(),
});
export type DuelCancelResult = z.infer<typeof DuelCancelResult>;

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

/* ----------------------------------- towers --------------------------------- */

export const TowersStartPayload = z.object({
	difficulty: z.enum(TOWERS_DIFFICULTIES),
	stakeCents: z
		.number()
		.int()
		.min(CASINO_LIMITS.towers.min)
		.max(CASINO_LIMITS.towers.max),
});
export type TowersStartPayload = z.infer<typeof TowersStartPayload>;

export const TowersStartResult = z.object({
	balanceCents: Balance,
	columns: z.number().int(),
	difficulty: z.enum(TOWERS_DIFFICULTIES),
	luckyCoins: z.number().int(),
	/** Multiplier (tenths) after clearing each row. */
	multipliers: z.array(z.number().int()),
	/** Stake refunded from a previous unfinished run that this start replaced. */
	replacedRefundCents: z.number().int(),
	runId: ObjectIdString,
	/** sha256 of the run's server seed (the layout is fixed at start). */
	serverSeedHash: z.string(),
	stakeCents: z.number().int(),
	totalRows: z.number().int(),
});
export type TowersStartResult = z.infer<typeof TowersStartResult>;

export const casinoTowersStart = defineEvent({
	class: "casino",
	description:
		'Start a towers run (legacy casino/tower.sp, rows 161–162): debits the stake and 15 lucky coins atomically (INSUFFICIENT_FUNDS, NOT_ENOUGH_LUCKY_COINS). Rows follow the legacy stake tables per difficulty; the bomb layout is derived from a server seed committed now. Starting again cancels the player\'s unfinished run and refunds its stake (legacy "previous game session has been cancelled").',
	domain: "casino",
	emitters: ["titan-casino"],
	immediate: true,
	limits: { perPlayerPerMinute: 10, perServerPerMinute: 120 },
	payload: TowersStartPayload,
	result: TowersStartResult,
	type: "casino.towers.start",
});

/** Columns of one row as revealed after a loss or a finished run (1-based bomb columns). */
export const TowersRowReveal = z.object({
	bombs: z.array(z.number().int().min(1).max(3)),
});

export const TowersStepPayload = z.object({
	/** 1-based staircase (medium: 1–2). */
	column: z.number().int().min(1).max(3),
	runId: ObjectIdString,
});
export type TowersStepPayload = z.infer<typeof TowersStepPayload>;

export const TowersStepResult = z.object({
	balanceCents: Balance,
	/** Rows cleared after this step. */
	cleared: z.number().int(),
	column: z.number().int(),
	/** Full layout, revealed when the run ended (lost or finished). */
	layout: z.array(TowersRowReveal).nullable(),
	multiplier: z.number().int(),
	/** Credits paid (finished run: auto cash-out at the top). */
	payoutCents: z.number().int(),
	/** Bomb columns of the row that was just played. */
	rowBombs: z.array(z.number().int()),
	runId: ObjectIdString,
	safe: z.boolean(),
	stakeCents: z.number().int(),
	status: z.enum(["active", "lost", "cashedOut"]),
	totalRows: z.number().int(),
});
export type TowersStepResult = z.infer<typeof TowersStepResult>;

export const casinoTowersStep = defineEvent({
	class: "casino",
	description:
		"Climb one row by picking a staircase. Easy/medium: the bomb column loses; hard: only the one safe column survives. A loss ends the run (stake kept by the house); clearing the last row cashes out automatically at the top multiplier. RUN_NOT_ACTIVE when the run already ended, INVALID_COLUMN for a column the difficulty does not have.",
	domain: "casino",
	emitters: ["titan-casino"],
	immediate: true,
	limits: { perPlayerPerMinute: 60, perServerPerMinute: 600 },
	payload: TowersStepPayload,
	result: TowersStepResult,
	type: "casino.towers.step",
});

export const TowersCashoutPayload = z.object({ runId: ObjectIdString });
export type TowersCashoutPayload = z.infer<typeof TowersCashoutPayload>;

export const TowersCashoutResult = z.object({
	balanceCents: Balance,
	cleared: z.number().int(),
	difficulty: z.enum(TOWERS_DIFFICULTIES),
	layout: z.array(TowersRowReveal),
	multiplier: z.number().int(),
	payoutCents: z.number().int(),
	runId: ObjectIdString,
	stakeCents: z.number().int(),
});
export type TowersCashoutResult = z.infer<typeof TowersCashoutResult>;

export const casinoTowersCashout = defineEvent({
	class: "casino",
	description:
		"Bail out with the current winnings: stake × the multiplier of the rows cleared (×1.0 before the first row). The profit beyond the stake counts as credits out. RUN_NOT_ACTIVE when the run already ended.",
	domain: "casino",
	emitters: ["titan-casino"],
	immediate: true,
	limits: { perPlayerPerMinute: 20, perServerPerMinute: 300 },
	payload: TowersCashoutPayload,
	result: TowersCashoutResult,
	type: "casino.towers.cashout",
});

/* ---------------------------------- bounties -------------------------------- */

export const BountyPlacePayload = z.object({
	amountCents: z
		.number()
		.int()
		.min(CASINO_LIMITS.bounty.min)
		.max(CASINO_LIMITS.bounty.max),
	targetSteamId: SteamId64,
});
export type BountyPlacePayload = z.infer<typeof BountyPlacePayload>;

export const BountyPlaceResult = z.object({
	amountCents: z.number().int(),
	balanceCents: Balance,
	bountyId: ObjectIdString,
	/** Open bounty total on the target after this one. */
	targetOpenCents: z.number().int(),
	targetSteamId: SteamId64,
});
export type BountyPlaceResult = z.infer<typeof BountyPlaceResult>;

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

export const MapEndPayload = z.object({ map: z.string().max(64) });
export type MapEndPayload = z.infer<typeof MapEndPayload>;

export const MapEndResult = z.object({
	duelsCancelled: z.number().int(),
	/** Each refunded jackpot entry (reason map_end), for the plugin's log and chat lines. */
	jackpot: z.array(JackpotRefund),
	jackpotRefunds: z.number().int(),
	refundedCents: z.number().int(),
	towerRefunds: z.number().int(),
});
export type MapEndResult = z.infer<typeof MapEndResult>;

export const casinoMapEnd = defineEvent({
	class: "casino",
	description:
		"Map end on this server (legacy core.sp:1196,1205 / titan-core.sp:1163,1172): refunds every open jackpot deposit, refunds the stake (not the lucky coins) of unfinished tower runs and cancels open duels with refunds — only escrow created at or before the event. Server-scoped and not immediate (it must not expire).",
	domain: "casino",
	emitters: ["titan-casino"],
	limits: { perServerPerMinute: 10 },
	payload: MapEndPayload,
	result: MapEndResult,
	serverScoped: true,
	type: "casino.mapEnd",
});

/* ---------------------------------- sections -------------------------------- */

export const BountySectionSchema = z.object({
	/** Number of open bounties on the player. */
	count: z.number().int().min(0),
	/** Total open bounty reward on the player (cents). */
	openCents: z.number().int().min(0),
});
export type BountySection = z.infer<typeof BountySectionSchema>;

export const bountySection = defineSection({
	description:
		"Open bounties on the player (legacy Client_CheckBounty, row 153): total reward and count. `bounty.openCents` is patched hot by place/claim.",
	domain: "casino",
	name: "bounty",
	schema: BountySectionSchema,
	visibility: "private",
});

/* ----------------------------------- reads ---------------------------------- */

export const BountiesTopQuery = z.object({
	limit: z.coerce.number().int().min(1).max(50).default(6),
	page: z.coerce.number().int().min(0).max(10_000).default(0),
});

export const BountiesTopEntry = z.object({
	/** Unix seconds of the newest open bounty on the target. */
	lastPlacedAt: z.number().int(),
	name: z.string(),
	rank: z.number().int(),
	steamId: SteamId64,
	totalCents: z.number().int(),
});

/** `GET /bounties/top?page&limit` (legacy T_Bounties: open bounties by target, biggest first). */
export const BountiesTopPage = z.object({
	hasMore: z.boolean(),
	items: z.array(BountiesTopEntry),
	page: z.number().int(),
});
export type BountiesTopPage = z.infer<typeof BountiesTopPage>;

/** `GET /casino/jackpot/current`: this server's open round (resume after a plugin reload). */
export const JackpotCurrent = z.object({
	round: z
		.object({
			entries: z.array(
				z.object({
					cents: z.number().int(),
					name: z.string(),
					steamId: SteamId64,
				})
			),
			roundId: z.string(),
			serverSeedHash: z.string(),
			totalCents: z.number().int(),
		})
		.nullable(),
});
export type JackpotCurrent = z.infer<typeof JackpotCurrent>;

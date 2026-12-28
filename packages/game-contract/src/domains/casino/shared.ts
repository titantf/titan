// What every casino game shares: stakes, balances and the fair-draw proof.
// Re-exported by domains/casino.ts.
import { z } from "zod";

/* -------------------------------- constants -------------------------------- */

/** Lucky Coins one player can put into one in-game jackpot or duel (a duel for 0 is a free game). */
export const CASINO_COINS_MAX = 100_000;

/** Ranges in cents (legacy casino/menu.sp rulesets + command checks); only the bounty still takes credits (#1770). */
export const CASINO_LIMITS = {
	/** Bounty: $0.10 – $10,000, what one player may lose to others in a day (P2P_DAILY_LOSS_CENTS). */
	bounty: { max: 1_000_000, min: 10 },
	/** Coinflip / RPS duels: $0 – $100,000 (Command_*_SetBet accepts 0). */
	duel: { max: 10_000_000, min: 0 },
	/** Jackpot deposit: $0.10 – $5,000 (jackpot.sp Command_Jackpot). */
	jackpot: { max: 500_000, min: 10 },
	/** Towers stake: $0.10 – $100 (tower.sp Command_Towers). */
	towers: { max: 10_000, min: 10 },
} as const;

/* ------------------------------- shared shapes ------------------------------ */

export const Balance = z.number().int();
/** Lucky Coins held, moved or left in a wallet. */
export const Coins = z.number().int();

/** Revealed seed of a provably-fair draw (sha256(serverSeed) was committed first). */
export const FairProof = z.object({
	clientSeed: z.string(),
	nonce: z.number().int(),
	serverSeed: z.string(),
	serverSeedHash: z.string(),
});
export type FairProof = z.infer<typeof FairProof>;

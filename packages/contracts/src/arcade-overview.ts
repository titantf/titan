/**
 * `GET /api/casino/overview`: what every card on the arcade page shows live
 * (#2044). One part per game. A part is `null` when the game is off, when the
 * viewer may not see it, or when its numbers could not be read: the other
 * cards go on. What belongs to the viewer is `null` for a visitor.
 *
 * Coins are Lucky Coins, pots of the lottery, the safe and the giveaways are
 * credits in cents, times are ISO strings.
 */
import type { ClaimStatus } from "./daily-games/week";

/** Who leads a board now. */
export interface ArcadeLeader {
	name: string;
	/** The viewer leads. */
	you: boolean;
}

/** Plinko and Slide: a round is over with its bet, so nobody sits there. */
export interface ArcadeBestPay {
	/** The best multiplier of the last 50 rounds, in hundredths; null for none. */
	best: number | null;
}

export interface ArcadeOverview {
	bingo: {
		cards: number;
		/** Cards of the viewer in this draw. */
		mine: number | null;
		phase: "draw" | "sale";
		players: number;
		/** Both prizes together. */
		pot: number;
		startsAt: string;
	} | null;
	blackjack: { coins: number; players: number } | null;
	climb: {
		/** The viewer's best floor on today's tower. */
		best: number | null;
		leader: (ArcadeLeader & { floor: number }) | null;
		/** When the next tower opens. */
		nextAt: string;
	} | null;
	coinflips: {
		/** The biggest open stake, 0 with no open flip. */
		best: number;
		open: number;
	} | null;
	crash: {
		coins: number;
		players: number;
		/** The next takeoff; null while nobody has bet or rockets fly. */
		startsAt: string | null;
	} | null;
	daily: {
		me: {
			claim: ClaimStatus;
			coins: number;
			games: number;
			maxCoins: number;
			played: number;
		} | null;
		nextResetAt: string;
	} | null;
	farm: {
		me: {
			dripCap: number;
			drips: number;
			growing: number;
			/** Drips the crop closest to harvest still needs. */
			nextNeeds: number | null;
			ready: number;
		} | null;
	} | null;
	fishing: {
		/** This week's heaviest catch of all players. */
		best: { grams: number; name: string } | null;
		me: { basket: number; caught: number } | null;
		/** Different things in the pond. */
		total: number;
	} | null;
	fortune: {
		me: {
			bonusAt: string;
			bonusReady: boolean;
			/** Attacks and raids the player has not looked at yet. */
			hits: number;
			nextSpinAt: string | null;
			spins: number;
		} | null;
	} | null;
	giveaways: { active: number; nextEndsAt: string | null; pot: number } | null;
	jackpot: {
		coins: number;
		/** Null while the round waits for players. */
		drawAt: string | null;
		entered: boolean;
		players: number;
	} | null;
	lottery: {
		drawAt: string;
		/** Tickets of the viewer in this draw. */
		mine: number | null;
		number: number;
		pot: number;
		ticketCount: number;
	} | null;
	mine: {
		me: {
			bars: number;
			barsPerDay: number;
			/** Ore in the mine, 10 grains to one ore. */
			grains: number;
			/** Grains the next bar takes; null once all of today are smelted. */
			nextPrice: number | null;
			/** Bars the furnace can smelt now. */
			ready: number;
			/** The helpers wait for a visit. */
			stopped: boolean;
			weekFull: boolean;
		} | null;
	} | null;
	mines: {
		/** Lucky Coins the viewer has in an open round; null without one. */
		mine: number | null;
	} | null;
	plinko: ArcadeBestPay | null;
	poker: { players: number } | null;
	rhythm: {
		/** The viewer's best score so far, in thousandths. */
		best: number | null;
		/** Best score of today. */
		leader: (ArcadeLeader & { score: number }) | null;
	} | null;
	roulette: {
		coins: number;
		players: number;
		/** The next spin; null while nobody has bet. */
		spinsAt: string | null;
	} | null;
	safe: {
		attemptCount: number;
		number: number;
		pot: number;
		startedAt: string;
	} | null;
	/** Smissmas Sleigh Run; null outside December. */
	sleigh: {
		/** Best score on today's route. */
		best: (ArcadeLeader & { score: number }) | null;
		closesAt: string;
		/** The viewer's best score on today's route. */
		mine: number | null;
	} | null;
	slide: ArcadeBestPay | null;
}

export type ArcadeOverviewGame = keyof ArcadeOverview;

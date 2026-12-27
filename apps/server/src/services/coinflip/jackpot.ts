// Super Jackpot game logic (legacy deposit_items.php, draw_jackpot.php).
// Players put in Lucky Coins and the winner gets the whole pot (#1770); a round
// that still holds items is only drawn or returned. Refunds live in
// jackpot-refund.ts, read models in jackpot-queries.ts.
import {
	coinsText,
	type JackpotDepositResult,
	type JackpotDrawResult,
} from "@hype/contracts/coinflip";
import {
	ActivityModel,
	JackpotModel,
	mongoose,
	NotificationModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
import { formatCredits } from "@hype/db/lib/wallet";

import { assertNotTradeBanned } from "../core/trade-bans";
import { shareJackpotWin } from "../social/moment-events";
import type { Actor } from "./coinflips";
import { CoinflipError } from "./errors";
import { awardCoins, awardStake, type GameRef, stakeCoins } from "./escrow";
import {
	findTicketHolder,
	newJackpotSeeds,
	nextDrawTime,
	type RoundTickets,
	roundTickets,
	winningTicket,
} from "./fair";
import { invalidateCoinflipReads } from "./read-cache";
import { nextNumber } from "./sequence";
import { playerCards } from "./users";

/** Players needed before the half-hourly draw happens. */
export const JACKPOT_MIN_PLAYERS = 2;
/** A lone participant is refunded after waiting this long for an opponent. */
export const JACKPOT_LONE_REFUND_MS = 24 * 60 * 60 * 1000;

export interface ParticipantRow {
	/** Missing in a round played with items. */
	coins?: number;
	deposit: number;
	firstDepositAt: Date;
	itemCount: number;
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

export interface JackpotRow {
	_id: mongoose.Types.ObjectId;
	/** The pot; missing in a round played with items. */
	coins?: number;
	createdAt: Date;
	drawAt?: Date | null;
	ended: boolean;
	endedAt?: Date | null;
	hash: string;
	itemCount: number;
	lastDepositAt?: Date | null;
	participants: ParticipantRow[];
	publicSeed: string;
	round: number;
	serverSeed?: string;
	sum: number;
	winnerChance?: number | null;
	winnerId?: mongoose.Types.ObjectId | null;
	winnerSteamId?: string | null;
	winningFactor?: string;
	winningTicket?: number | null;
}

export const gameRef = (refId: mongoose.Types.ObjectId): GameRef => ({
	refId,
	refType: "Jackpot",
});

/** The chance in percent of the player at `index`. */
export const chanceOf = (
	{ holders, total }: RoundTickets,
	index: number
): number =>
	total > 0
		? Math.round(((holders[index]?.deposit ?? 0) / total) * 10_000) / 100
		: 0;

/** What a pot is worth in words: Lucky Coins, or dollars of items (before). */
export const potText = (round: Pick<JackpotRow, "coins" | "sum">): string =>
	round.coins ? coinsText(round.coins) : `$${formatCredits(round.sum)}`;

/* ------------------------------ round lifecycle ---------------------------- */

async function createRound(session: mongoose.ClientSession): Promise<void> {
	const round = await nextNumber("jackpot", session);
	const seeds = newJackpotSeeds(round);
	await JackpotModel.create(
		[
			{
				createdAt: new Date(),
				hash: seeds.hash,
				publicSeed: seeds.publicSeed,
				round,
				serverSeed: seeds.serverSeed,
				winningFactor: seeds.winningFactor,
			},
		],
		{ session }
	);
}

/** The running round, created if missing (idempotent; unique index guards races). */
export async function ensureCurrentRound(): Promise<JackpotRow> {
	const existing = await JackpotModel.findOne({
		ended: false,
	}).lean<JackpotRow>();
	if (existing) {
		return existing;
	}
	try {
		await withTransaction(async (session) => {
			const again = await JackpotModel.exists({ ended: false }).session(
				session
			);
			if (!again) {
				await createRound(session);
			}
		});
	} catch (error) {
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
	}
	const current = await JackpotModel.findOne({
		ended: false,
	}).lean<JackpotRow>();
	if (!current) {
		throw new Error("Could not create a jackpot round");
	}
	return current;
}

export type RoundResult = JackpotDrawResult;

/**
 * Draw a round inside `session`: winning ticket = 1 + trunc(coins ×
 * winning_factor), tickets assigned in deposit order (./fair). Pays out the
 * whole pot, notifies everyone and opens the next round. Returns null when already drawn.
 */
export async function resolveRound(
	jackpotId: mongoose.Types.ObjectId,
	session: mongoose.ClientSession
): Promise<RoundResult | null> {
	const jp = await JackpotModel.findOne({ _id: jackpotId, ended: false })
		.select("+serverSeed +winningFactor")
		.session(session)
		.lean<JackpotRow>();
	if (!(jp?.winningFactor && jp.participants.length > 0)) {
		return null;
	}
	const tickets = roundTickets(jp);
	const ticket = winningTicket(tickets, jp.winningFactor);
	const holder = findTicketHolder(tickets, ticket);
	const index = holder >= 0 ? holder : jp.participants.length - 1;
	const winner = jp.participants[index];
	if (!winner) {
		return null;
	}
	const chance = chanceOf(tickets, index);
	const now = new Date();
	const closed = await JackpotModel.findOneAndUpdate(
		{ _id: jp._id, ended: false },
		{
			$set: {
				ended: true,
				endedAt: now,
				winnerChance: chance,
				winnerId: winner.userId,
				winnerSteamId: winner.steamId,
				winningTicket: ticket,
			},
		},
		{ projection: { _id: 1 }, session }
	).lean();
	if (!closed) {
		return null;
	}
	await createRound(session);

	const coins = jp.coins ?? 0;
	if (coins > 0) {
		await awardCoins(gameRef(jp._id), winner.userId, coins, session);
	} else {
		// The other players' items reach the winner's found-items inbox; the
		// "You have won" notification below is the notice.
		await awardStake(
			gameRef(jp._id),
			{ steamId: winner.steamId, userId: winner.userId },
			session,
			{ method: "reward", silent: true }
		);
	}

	const cards = await playerCards([winner.userId]);
	const winnerName = cards.get(String(winner.userId))?.name || "Someone";
	const amount = potText(jp);
	const chanceText = `${chance.toFixed(2)}%`;
	const base = {
		category: "casino" as const,
		createdAt: now,
		payload: {
			href: `/arcade/jackpot/history#round-${jp.round}`,
			round: jp.round,
		},
		title: `Super Jackpot #${jp.round}`,
	};
	await NotificationModel.insertMany(
		jp.participants.map((p) =>
			p.userId.equals(winner.userId)
				? {
						...base,
						message: `You have won ${amount} with a ${chanceText} chance of winning.`,
						recipientId: p.userId,
						type: "jackpot.won",
					}
				: {
						...base,
						message: `${winnerName} has won ${amount} with a ${chanceText} chance of winning.`,
						recipientId: p.userId,
						senderId: winner.userId,
						type: "jackpot.lost",
					}
		),
		{ session }
	);
	await ActivityModel.create(
		[
			{
				actorId: winner.userId,
				createdAt: now,
				payload: {
					chance,
					round: jp.round,
					...(coins > 0 ? { coins } : { value: jp.sum }),
				},
				refId: String(jp._id),
				refType: "Jackpot",
				type: "jackpot.won",
			},
		],
		{ session }
	);
	if (coins > 0) {
		await shareJackpotWin(
			winner.userId,
			{ chance, coins, round: jp.round },
			{ now, refId: String(jp._id), refType: "Jackpot", session }
		);
	}
	return {
		chance,
		coins,
		round: jp.round,
		sum: jp.sum,
		winnerId: String(winner.userId),
	};
}

/** Cron: draw every running round whose draw time has passed (≥ 2 players). */
export async function drawDueRounds(now = new Date()): Promise<RoundResult[]> {
	await ensureCurrentRound();
	const due = await JackpotModel.find({
		drawAt: { $lte: now },
		ended: false,
		[`participants.${JACKPOT_MIN_PLAYERS - 1}`]: { $exists: true },
	})
		.select("_id")
		.lean<{ _id: mongoose.Types.ObjectId }[]>();
	const results: RoundResult[] = [];
	for (const { _id } of due) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per round
		const result = await withTransaction((session) =>
			resolveRound(_id, session)
		);
		if (result) {
			results.push(result);
		}
	}
	if (due.length > 0) {
		invalidateCoinflipReads();
	}
	return results;
}

/* --------------------------------- deposit -------------------------------- */

export async function depositToJackpot(
	actor: Actor,
	round: number,
	coins: number
): Promise<JackpotDepositResult> {
	const userId = new mongoose.Types.ObjectId(String(actor.userId));
	return await withTransaction(async (session) => {
		await assertNotTradeBanned({ userId }, [], new Date(), session);
		const jp = await JackpotModel.findOne({ round })
			.select("_id ended itemCount participants")
			.session(session)
			.lean<JackpotRow>();
		if (!jp || jp.ended) {
			throw new CoinflipError("ENDED", "This jackpot has already ended.", 409);
		}
		if (jp.participants.some((p) => p.userId.equals(userId))) {
			throw new CoinflipError(
				"DEPOSITED",
				"You are already entered into this jackpot.",
				409
			);
		}
		if (jp.itemCount > 0) {
			throw new CoinflipError(
				"CLOSED",
				"This round was started with items. It ends soon, and the next one takes Lucky Coins.",
				409
			);
		}
		await stakeCoins(gameRef(jp._id), userId, coins, session);
		const now = new Date();
		// Atomic guard: one deposit per user per running round.
		const updated = await JackpotModel.findOneAndUpdate(
			{
				_id: jp._id,
				ended: false,
				itemCount: 0,
				"participants.userId": { $ne: userId },
			},
			{
				$inc: { coins },
				$push: {
					participants: {
						coins,
						deposit: 0,
						firstDepositAt: now,
						itemCount: 0,
						steamId: actor.steamId,
						userId,
					},
				},
				$set: { lastDepositAt: now },
			},
			{
				projection: { drawAt: 1, participants: 1 },
				returnDocument: "after",
				session,
			}
		).lean<JackpotRow>();
		if (!updated) {
			throw new CoinflipError(
				"DEPOSITED",
				"You are already entered into this jackpot.",
				409
			);
		}
		if (!updated.drawAt && updated.participants.length >= JACKPOT_MIN_PLAYERS) {
			await JackpotModel.updateOne(
				{ _id: jp._id },
				{ $set: { drawAt: nextDrawTime(now) } },
				{ session }
			);
		}
		return { coins, round };
	}).finally(invalidateCoinflipReads);
}

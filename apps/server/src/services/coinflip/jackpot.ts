// Super Jackpot game logic (legacy deposit_items.php, draw_jackpot.php) plus
// the lone-participant refund (new). Read models live in jackpot-queries.ts.
import {
	JACKPOT_MAX_DEPOSIT_ITEMS,
	type JackpotDepositResult,
	type JackpotDrawResult,
} from "@hype/contracts/coinflip";
import {
	ActivityModel,
	JackpotItemModel,
	JackpotModel,
	mongoose,
	NotificationModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
import { formatCredits } from "@hype/db/lib/wallet";
import { shareJackpotWin } from "../social/moment-events";
import type { Actor } from "./coinflips";
import { CoinflipError } from "./errors";
import {
	awardStake,
	holdStakeItems,
	moveHouseCutToLottery,
	returnStake,
} from "./escrow";
import {
	findTicketHolder,
	newJackpotSeeds,
	nextDrawTime,
	winningTicket,
} from "./fair";
import { invalidateCoinflipReads } from "./read-cache";
import { nextNumber } from "./sequence";
import { playerCards } from "./users";

/** A round ends immediately once the pot holds this many items. */
export const JACKPOT_MAX_ITEMS = 500;
/** Players needed before the half-hourly draw happens. */
export const JACKPOT_MIN_PLAYERS = 2;
/** A lone participant is refunded after waiting this long for an opponent. */
export const JACKPOT_LONE_REFUND_MS = 24 * 60 * 60 * 1000;

export interface ParticipantRow {
	deposit: number;
	firstDepositAt: Date;
	itemCount: number;
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

export interface JackpotRow {
	_id: mongoose.Types.ObjectId;
	createdAt: Date;
	drawAt?: Date | null;
	ended: boolean;
	endedAt?: Date | null;
	hash: string;
	houseCut?: { price: number } | null;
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

export const chanceOf = (deposit: number, total: number) =>
	total > 0 ? Math.round((deposit / total) * 10_000) / 100 : 0;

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
 * Draw a round inside `session`: winning ticket = trunc(sum × winning_factor),
 * tickets assigned in deposit order. Pays out (minus the house cut), notifies
 * everyone and opens the next round. Returns null when already drawn.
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
	const ticket = winningTicket(jp.sum, jp.winningFactor);
	const index = findTicketHolder(jp.participants, ticket);
	const winner =
		jp.participants[index >= 0 ? index : jp.participants.length - 1];
	if (!winner) {
		return null;
	}
	const chance = chanceOf(winner.deposit, jp.sum);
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

	const potItems = await JackpotItemModel.find({ jackpotId: jp._id })
		.select("bankItemId price")
		.session(session)
		.lean<{ bankItemId: mongoose.Types.ObjectId; price: number }[]>();
	const houseCut = await moveHouseCutToLottery(
		potItems,
		jp.sum,
		{ refId: jp._id, refType: "Jackpot" },
		{ steamId: winner.steamId, userId: winner.userId },
		session
	);
	// The other players' stakes reach the winner's found-items inbox; the
	// "You have won" notification below is the notice.
	await awardStake(
		{ refId: jp._id, refType: "Jackpot" },
		{ steamId: winner.steamId, userId: winner.userId },
		session,
		{ method: "reward", silent: true }
	);
	if (houseCut) {
		await JackpotModel.updateOne(
			{ _id: jp._id },
			{ $set: { houseCut } },
			{ session }
		);
	}

	const cards = await playerCards([winner.userId]);
	const winnerName = cards.get(String(winner.userId))?.name || "Someone";
	const amount = `$${formatCredits(jp.sum)}`;
	const chanceText = `${chance.toFixed(2)}%`;
	const base = {
		category: "casino" as const,
		createdAt: now,
		payload: {
			href: `/casino/jackpot/history#round-${jp.round}`,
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
				payload: { chance, round: jp.round, value: jp.sum },
				refId: String(jp._id),
				refType: "Jackpot",
				type: "jackpot.won",
			},
		],
		{ session }
	);
	await shareJackpotWin(
		winner.userId,
		{ chance, round: jp.round, valueCents: jp.sum },
		{ now, refId: String(jp._id), refType: "Jackpot", session }
	);
	return {
		chance,
		round: jp.round,
		sum: jp.sum,
		winnerId: String(winner.userId),
	};
}

/**
 * Refund a round's only participant (new; legacy kept the items locked until
 * a second player showed up). Conditional on the round still being open with
 * exactly that one participant, so a concurrent second deposit wins the race.
 */
export function refundLoneParticipant(
	jackpotId: mongoose.Types.ObjectId,
	now = new Date()
): Promise<{ returned: number; userId: string } | null> {
	return withTransaction(async (session) => {
		const jp = await JackpotModel.findOne({
			_id: jackpotId,
			ended: false,
			participants: { $size: 1 },
		})
			.select("_id round participants")
			.session(session)
			.lean<JackpotRow>();
		const lone = jp?.participants[0];
		if (!(jp && lone)) {
			return null;
		}
		const reset = await JackpotModel.updateOne(
			{
				_id: jp._id,
				ended: false,
				participants: { $size: 1 },
				"participants.0.userId": lone.userId,
			},
			{
				$set: { itemCount: 0, participants: [], sum: 0 },
				$unset: { drawAt: 1, lastDepositAt: 1 },
			},
			{ session }
		);
		if (reset.modifiedCount !== 1) {
			return null;
		}
		const returned = await returnStake(
			{ refId: jp._id, refType: "Jackpot" },
			session
		);
		await JackpotItemModel.deleteMany({ jackpotId: jp._id }, { session });
		await NotificationModel.create(
			[
				{
					category: "casino",
					createdAt: now,
					message:
						"Nobody else joined the jackpot, so your items were returned to your inventory.",
					payload: { href: "/casino/jackpot", round: jp.round },
					recipientId: lone.userId,
					title: `Super Jackpot #${jp.round}`,
					type: "jackpot.refunded",
				},
			],
			{ session }
		);
		return { returned, userId: String(lone.userId) };
	});
}

/** Job body: refund lone participants that waited longer than JACKPOT_LONE_REFUND_MS. */
export async function refundStaleRounds(now = new Date()): Promise<number> {
	const stale = await JackpotModel.find({
		ended: false,
		lastDepositAt: { $lte: new Date(now.getTime() - JACKPOT_LONE_REFUND_MS) },
		participants: { $size: 1 },
	})
		.select("_id")
		.lean<{ _id: mongoose.Types.ObjectId }[]>();
	let refunded = 0;
	for (const { _id } of stale) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per round
		if (await refundLoneParticipant(_id, now)) {
			refunded += 1;
		}
	}
	if (refunded > 0) {
		invalidateCoinflipReads();
	}
	return refunded;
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
	itemIds: string[]
): Promise<JackpotDepositResult> {
	const ids = [...new Set(itemIds)];
	if (ids.length === 0) {
		throw new CoinflipError("MIN", "Select at least one item.");
	}
	if (ids.length > JACKPOT_MAX_DEPOSIT_ITEMS) {
		throw new CoinflipError(
			"MAX",
			`You can deposit at most ${JACKPOT_MAX_DEPOSIT_ITEMS} items.`
		);
	}
	const userId = new mongoose.Types.ObjectId(String(actor.userId));
	return await withTransaction(async (session) => {
		const jp = await JackpotModel.findOne({ round })
			.select("_id ended participants")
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
		const items = await holdStakeItems(
			userId,
			ids,
			{ refId: jp._id, refType: "Jackpot" },
			session,
			{ requirePositivePrice: true }
		);
		const deposit = items.reduce((s, i) => s + i.price, 0);
		const now = new Date();
		// Atomic guard: one deposit per user per running round.
		const updated = await JackpotModel.findOneAndUpdate(
			{ _id: jp._id, ended: false, "participants.userId": { $ne: userId } },
			{
				$inc: { itemCount: items.length, sum: deposit },
				$push: {
					participants: {
						deposit,
						firstDepositAt: now,
						itemCount: items.length,
						steamId: actor.steamId,
						userId,
					},
				},
				$set: { lastDepositAt: now },
			},
			{
				projection: { drawAt: 1, itemCount: 1, participants: 1 },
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
		await JackpotItemModel.insertMany(
			items.map((i) => ({
				// The held copy (stored name).
				bankItemId: i.id,
				createdAt: now,
				description: i.description,
				image: i.image,
				jackpotId: jp._id,
				name: i.name,
				price: i.price,
				quality: i.quality,
				steamId: actor.steamId,
				storeItemId: i.storeItemId,
				userId,
			})),
			{ session }
		);
		const resolved =
			updated.itemCount >= JACKPOT_MAX_ITEMS
				? await resolveRound(jp._id, session)
				: null;
		return { deposit, resolved, round };
	}).finally(invalidateCoinflipReads);
}

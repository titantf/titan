// Coinflip game logic (legacy new_coinflip.php, join_coinflip.php) plus the
// host cancel (new). Both players put in the same number of Lucky Coins and
// the winner gets all of them (#1770). Read models live in coinflip-queries.ts.
import {
	type CancelCoinflipResult,
	type CreateCoinflipResult,
	coinsText,
	type JoinResult,
} from "@hype/contracts/coinflip";
import {
	ActivityModel,
	CoinflipItemModel,
	CoinflipModel,
	type CoinflipSide,
	mongoose,
	NotificationModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { Failures } from "../../lib/failures";
import { assertMayTrade, assertNotTradeBanned } from "../core/trade-bans";
import { shareCoinflipWin } from "../social/moment-events";
import { CoinflipError } from "./errors";
import {
	awardCoins,
	type GameRef,
	returnCoins,
	returnStake,
	stakeCoins,
} from "./escrow";
import { newCoinflipRoll } from "./fair";
import { invalidateCoinflipReads } from "./read-cache";
import { nextNumber } from "./sequence";
import { playerCards } from "./users";

export const SIDE_NAMES: Record<CoinflipSide, string> = { 1: "Red", 2: "Blue" };

export interface Actor {
	name: string;
	steamId: string;
	userId: string | mongoose.Types.ObjectId;
}

const gameRef = (refId: mongoose.Types.ObjectId): GameRef => ({
	refId,
	refType: "Coinflip",
});

/* --------------------------------- create --------------------------------- */

export async function createCoinflip(
	actor: Actor,
	side: CoinflipSide,
	coins: number
): Promise<CreateCoinflipResult> {
	const userId = new mongoose.Types.ObjectId(String(actor.userId));
	return await withTransaction(async (session) => {
		await assertNotTradeBanned({ userId }, [], new Date(), session);
		const _id = new mongoose.Types.ObjectId();
		await stakeCoins(gameRef(_id), userId, coins, session);
		const number = await nextNumber("coinflip", session);
		const roll = newCoinflipRoll();
		const now = new Date();
		await CoinflipModel.create(
			[
				{
					_id,
					coins,
					createdAt: now,
					hash: roll.hash,
					hostId: userId,
					hostSide: side,
					hostSteamId: actor.steamId,
					number,
					participantSide: side === 1 ? 2 : 1,
					publicSeed: roll.publicSeed,
					serverSeed: roll.serverSeed,
					win: roll.win,
				},
			],
			{ session }
		);
		return { coins, id: String(_id), number };
	}).finally(invalidateCoinflipReads);
}

/* ---------------------------------- join ---------------------------------- */

interface CoinflipSecretRow {
	_id: mongoose.Types.ObjectId;
	/** Missing on a flip played with items. */
	coins?: number;
	ended: boolean;
	hostId: mongoose.Types.ObjectId;
	hostSide: CoinflipSide;
	hostSteamId: string;
	number: number;
	participantId: mongoose.Types.ObjectId | null;
	serverSeed: string;
	win: CoinflipSide;
	winnerId?: mongoose.Types.ObjectId | null;
}

interface Party {
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

/** Notifications (legacy wording) + activity feed entry. */
async function announceResult(
	cf: CoinflipSecretRow,
	joiner: Party & { name: string },
	coins: number,
	hostWins: boolean,
	now: Date,
	session: mongoose.ClientSession
): Promise<void> {
	const cards = await playerCards([cf.hostId]);
	const hostName = cards.get(String(cf.hostId))?.name || "Unknown player";
	const base = {
		category: "casino" as const,
		createdAt: now,
		payload: { coinflip: cf.number, href: `/arcade/coinflips/${cf.number}` },
		title: `Coinflip #${cf.number}`,
	};
	const amount = coinsText(coins);
	const winnerId = hostWins ? cf.hostId : joiner.userId;
	const loserId = hostWins ? joiner.userId : cf.hostId;
	await NotificationModel.insertMany(
		[
			{
				...base,
				message: `You won ${amount} from ${hostWins ? joiner.name : hostName}.`,
				recipientId: winnerId,
				senderId: loserId,
				type: "coinflip.won",
			},
			{
				...base,
				message: `You lost ${amount} to ${hostWins ? hostName : joiner.name}.`,
				recipientId: loserId,
				senderId: winnerId,
				type: "coinflip.lost",
			},
		],
		{ session }
	);
	await ActivityModel.create(
		[
			{
				actorId: winnerId,
				createdAt: now,
				payload: {
					coins: coins * 2,
					loserId: String(loserId),
					number: cf.number,
				},
				refId: String(cf._id),
				refType: "Coinflip",
				type: "coinflip.won",
			},
		],
		{ session }
	);
	await shareCoinflipWin(
		winnerId,
		{ coins: coins * 2, number: cf.number },
		{ now, refId: String(cf._id), refType: "Coinflip", session }
	);
}

export async function joinCoinflip(
	actor: Actor,
	number: number,
	coins: number
): Promise<JoinResult> {
	const userId = new mongoose.Types.ObjectId(String(actor.userId));
	return await withTransaction(async (session) => {
		const cf = await CoinflipModel.findOne({ number })
			.select("+serverSeed +win")
			.session(session)
			.lean<CoinflipSecretRow>();
		if (!cf) {
			throw new CoinflipError("NOT_FOUND", "Coinflip lobby not found.", 404);
		}
		if (cf.participantId?.equals(userId) && cf.winnerId) {
			// The caller's own earlier join (a retry whose first response was
			// lost): report that result instead of "someone else joined".
			return {
				coins: cf.coins ?? 0,
				number: cf.number,
				serverSeed: cf.serverSeed,
				win: cf.win,
				winnerId: String(cf.winnerId),
				won: cf.winnerId.equals(userId),
			};
		}
		if (cf.ended || cf.participantId) {
			throw new CoinflipError(
				"ENDED",
				"Someone else has already joined this coinflip.",
				409
			);
		}
		if (cf.hostId.equals(userId)) {
			throw new CoinflipError("OWN", "You cannot join your own coinflip.", 403);
		}
		if (!cf.coins) {
			throw new CoinflipError(
				"CLOSED",
				"This coinflip was made with items and can't be joined any more. The host gets the items back.",
				409
			);
		}
		if (cf.coins !== coins) {
			// The page showed something else: take nothing.
			throw new CoinflipError(
				"STAKE_CHANGED",
				`Joining this coinflip costs ${coinsText(cf.coins)}. Reload the page and try again.`,
				409
			);
		}
		// The stake of a banned host stays where it is: nobody joins after
		// the ban (../core/bans.ts, ../core/trade-bans.ts).
		await assertMayTrade(
			{ steamId: actor.steamId, userId },
			[{ steamId: cf.hostSteamId, userId: cf.hostId }],
			new Date(),
			session
		);
		await stakeCoins(gameRef(cf._id), userId, coins, session);
		const hostWins = cf.hostSide === cf.win;
		const winner = hostWins
			? { steamId: cf.hostSteamId, userId: cf.hostId }
			: { steamId: actor.steamId, userId };
		const now = new Date();
		// Atomic guard: exactly one joiner can close the flip.
		const closed = await CoinflipModel.findOneAndUpdate(
			{ _id: cf._id, ended: false, participantId: null },
			{
				$set: {
					ended: true,
					endedAt: now,
					participantId: userId,
					participantSteamId: actor.steamId,
					winnerId: winner.userId,
					winnerSteamId: winner.steamId,
				},
			},
			{ projection: { _id: 1 }, session }
		).lean();
		if (!closed) {
			throw new CoinflipError(
				"ENDED",
				"Someone else has already joined this coinflip.",
				409
			);
		}
		await awardCoins(gameRef(cf._id), winner.userId, coins * 2, session);
		await announceResult(
			cf,
			{ name: actor.name, steamId: actor.steamId, userId },
			coins,
			hostWins,
			now,
			session
		);
		return {
			coins,
			number: cf.number,
			serverSeed: cf.serverSeed,
			win: cf.win,
			winnerId: String(winner.userId),
			won: winner.userId.equals(userId),
		};
	}).finally(invalidateCoinflipReads);
}

/* --------------------------------- cancel --------------------------------- */

/**
 * Host-only cancel of an unjoined coinflip (new; legacy locked the items
 * forever). The flip is removed only while it is still open and unjoined
 * (single conditional delete), so a racing join either commits first (cancel
 * → 409 ENDED) or finds no flip (join → 404). Its Lucky Coins return to the
 * host, as do the items of a flip from before. `onReturned` runs in the same transaction, once per cancelled flip.
 */
export async function cancelCoinflip(
	actor: Actor,
	number: number,
	onReturned?: (session: mongoose.ClientSession) => Promise<unknown>
): Promise<CancelCoinflipResult> {
	const userId = new mongoose.Types.ObjectId(String(actor.userId));
	return await withTransaction(async (session) => {
		const cf = await CoinflipModel.findOne({ number })
			.select("_id coins hostId ended participantId")
			.session(session)
			.lean<{
				_id: mongoose.Types.ObjectId;
				coins?: number;
				ended: boolean;
				hostId: mongoose.Types.ObjectId;
				participantId: mongoose.Types.ObjectId | null;
			}>();
		if (!cf) {
			throw new CoinflipError("NOT_FOUND", "Coinflip lobby not found.", 404);
		}
		if (!cf.hostId.equals(userId)) {
			throw new CoinflipError(
				"NOT_HOST",
				"Only the host can cancel this coinflip.",
				403
			);
		}
		const removed = await CoinflipModel.findOneAndDelete(
			{ _id: cf._id, ended: false, hostId: userId, participantId: null },
			{ projection: { _id: 1 }, session }
		).lean();
		if (!removed) {
			throw new CoinflipError(
				"ENDED",
				"Someone else has already joined this coinflip.",
				409
			);
		}
		const coins = cf.coins ?? 0;
		let items = 0;
		if (coins > 0) {
			await returnCoins(gameRef(cf._id), userId, coins, session);
		} else {
			items = await returnStake(gameRef(cf._id), session);
			await CoinflipItemModel.deleteMany({ coinflipId: cf._id }, { session });
		}
		await onReturned?.(session);
		return { coins, items, number };
	}).finally(invalidateCoinflipReads);
}

/** Open coinflips older than this are cancelled by the expiry job. */
export const COINFLIP_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;

/** How many flips `cancelOpenFlips` reads at a time. */
const CANCEL_LIMIT = 500;

interface CancelledFlip {
	hostId: string;
	items: number;
	number: number;
}

interface OpenFlip {
	hostId: mongoose.Types.ObjectId;
	hostSteamId: string;
	number: number;
}

/** The items a cancelled flip gave back; null when it was joined or cancelled meanwhile. */
async function cancelForHost(
	{ hostId, hostSteamId, number }: OpenFlip,
	message: string | undefined,
	now: Date
): Promise<number | null> {
	const tellHost = (session: mongoose.ClientSession) =>
		message
			? NotificationModel.create(
					[
						{
							category: "casino",
							createdAt: now,
							message,
							payload: { coinflip: number, href: "/arcade/coinflips" },
							recipientId: hostId,
							title: `Coinflip #${number}`,
							type: "coinflip.returned",
						},
					],
					{ session }
				)
			: Promise.resolve();
	try {
		const { items } = await cancelCoinflip(
			{ name: "", steamId: hostSteamId, userId: hostId },
			number,
			tellHost
		);
		return items;
	} catch (error) {
		if (error instanceof CoinflipError) {
			return null;
		}
		throw error;
	}
}

/**
 * Cancel the open flips that match, one transaction each, and tell each host
 * why when there is a `message`. A flip that was joined or cancelled meanwhile
 * is left alone. A flip that fails does not stop the others; the call throws
 * once all were tried. Returns how many it cancelled.
 */
export async function cancelOpenFlips(
	filter: Record<string, unknown>,
	{
		message,
		now = new Date(),
		onCancelled,
	}: {
		message?: string;
		now?: Date;
		onCancelled?: (flip: CancelledFlip) => void;
	} = {}
): Promise<number> {
	const failures = new Failures();
	let cancelled = 0;
	// Goes on by number, so a flip that failed is not read again.
	let last = -1;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: a limited number at a time
		const flips = await CoinflipModel.find({ ...filter, number: { $gt: last } })
			.select("hostId hostSteamId number")
			.sort({ number: 1 })
			.limit(CANCEL_LIMIT)
			.lean<OpenFlip[]>();
		for (const flip of flips) {
			const { number } = flip;
			last = number;
			// biome-ignore lint/performance/noAwaitInLoops: one flip per transaction
			const items = await failures.run(
				{ action: "coinflip.cancel_failed", coinflip: number },
				() => cancelForHost(flip, message, now)
			);
			if (typeof items === "number") {
				cancelled += 1;
				onCancelled?.({ hostId: String(flip.hostId), items, number });
			}
		}
		if (flips.length === 0) {
			break;
		}
	}
	failures.throwIfAny("coinflips could not be cancelled");
	return cancelled;
}

/** Job body: cancel every open coinflip nobody joined within the expiry window. */
export async function expireOpenCoinflips(
	now = new Date()
): Promise<{ expired: number }> {
	const expired = await cancelOpenFlips({
		createdAt: { $lte: new Date(now.getTime() - COINFLIP_EXPIRY_MS) },
		ended: false,
		participantId: null,
	});
	return { expired };
}

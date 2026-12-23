// Coinflip game logic (legacy new_coinflip.php, join_coinflip.php) plus the
// host cancel (new). Read models live in coinflip-queries.ts.
import {
	type CancelCoinflipResult,
	COINFLIP_MAX_ITEMS,
	type CreateCoinflipResult,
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
import { formatCredits } from "@hype/db/lib/wallet";

import { assertNotBanned } from "../core/bans";
import { shareCoinflipWin } from "../social/moment-events";
import { CoinflipError } from "./errors";
import {
	awardStake,
	holdStakeItems,
	moveHouseCutToLottery,
	returnStake,
	type StakeItem,
} from "./escrow";
import { newCoinflipRoll } from "./fair";
import { invalidateCoinflipReads } from "./read-cache";
import { nextNumber } from "./sequence";
import { playerCards } from "./users";

/** Join window: the joiner's value must be within ±3% of the host's. */
export const JOIN_TOLERANCE_PERCENT = 3;
export const MAX_ITEMS_PER_DEPOSIT = COINFLIP_MAX_ITEMS;

export const SIDE_NAMES: Record<CoinflipSide, string> = { 1: "Red", 2: "Blue" };

export interface Actor {
	name: string;
	steamId: string;
	userId: string | mongoose.Types.ObjectId;
}

export const joinRange = (hostSum: number) => ({
	max: Math.floor((hostSum * (100 + JOIN_TOLERANCE_PERCENT)) / 100),
	min: Math.ceil((hostSum * (100 - JOIN_TOLERANCE_PERCENT)) / 100),
});

/** Exact integer check of hostSum*0.97 <= total <= hostSum*1.03. */
export const isWithinJoinRange = (hostSum: number, total: number): boolean =>
	total * 100 >= hostSum * (100 - JOIN_TOLERANCE_PERCENT) &&
	total * 100 <= hostSum * (100 + JOIN_TOLERANCE_PERCENT);

const toItemDocs = (
	items: StakeItem[],
	coinflipId: mongoose.Types.ObjectId,
	now: Date
) =>
	items.map((i) => ({
		// The held copy (stored name).
		bankItemId: i.id,
		coinflipId,
		createdAt: now,
		description: i.description,
		image: i.image,
		name: i.name,
		price: i.price,
		quality: i.quality,
		steamId: i.steamId,
		storeItemId: i.storeItemId,
		userId: i.userId,
	}));

function validateItemIds(itemIds: string[]): string[] {
	const unique = [...new Set(itemIds)];
	if (unique.length === 0) {
		throw new CoinflipError("MIN", "Select at least one item.");
	}
	if (unique.length > MAX_ITEMS_PER_DEPOSIT) {
		throw new CoinflipError(
			"MAX",
			`You can deposit at most ${MAX_ITEMS_PER_DEPOSIT} items.`
		);
	}
	return unique;
}

/* --------------------------------- create --------------------------------- */

export async function createCoinflip(
	actor: Actor,
	side: CoinflipSide,
	itemIds: string[]
): Promise<CreateCoinflipResult> {
	const ids = validateItemIds(itemIds);
	const userId = new mongoose.Types.ObjectId(String(actor.userId));
	return await withTransaction(async (session) => {
		const _id = new mongoose.Types.ObjectId();
		const items = await holdStakeItems(
			userId,
			ids,
			{ refId: _id, refType: "Coinflip" },
			session
		);
		const hostSum = items.reduce((s, i) => s + i.price, 0);
		if (hostSum <= 0) {
			throw new CoinflipError("MIN", "Your deposit must have a value.");
		}
		const number = await nextNumber("coinflip", session);
		const roll = newCoinflipRoll();
		const now = new Date();
		await CoinflipModel.create(
			[
				{
					_id,
					createdAt: now,
					hash: roll.hash,
					hostId: userId,
					hostSide: side,
					hostSteamId: actor.steamId,
					hostSum,
					number,
					participantSide: side === 1 ? 2 : 1,
					publicSeed: roll.publicSeed,
					serverSeed: roll.serverSeed,
					win: roll.win,
				},
			],
			{ session }
		);
		await CoinflipItemModel.insertMany(toItemDocs(items, _id, now), {
			session,
		});
		return { hostSum, id: String(_id), number };
	}).finally(invalidateCoinflipReads);
}

/* ---------------------------------- join ---------------------------------- */

interface CoinflipSecretRow {
	_id: mongoose.Types.ObjectId;
	ended: boolean;
	hostId: mongoose.Types.ObjectId;
	hostSide: CoinflipSide;
	hostSteamId: string;
	hostSum: number;
	number: number;
	participantId: mongoose.Types.ObjectId | null;
	participantSum?: number | null;
	serverSeed: string;
	win: CoinflipSide;
	winnerId?: mongoose.Types.ObjectId | null;
}

interface Party {
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

/** House cut → lottery (attributed to the joiner), everything else → winner. */
async function settlePot(
	cf: CoinflipSecretRow,
	total: number,
	joiner: Party,
	winner: Party,
	session: mongoose.ClientSession
): Promise<void> {
	const potItems = await CoinflipItemModel.find({ coinflipId: cf._id })
		.select("bankItemId price")
		.session(session)
		.lean<{ bankItemId: mongoose.Types.ObjectId; price: number }[]>();
	const houseCut = await moveHouseCutToLottery(
		potItems,
		total + cf.hostSum,
		{ refId: cf._id, refType: "Coinflip" },
		joiner,
		session
	);
	// The loser's items reach the winner's found-items inbox. A joiner who won
	// watches the flip on the website (seen there); a host who won is told by
	// the result notification (announceResult), so no second notice.
	await awardStake({ refId: cf._id, refType: "Coinflip" }, winner, session, {
		method: "reward",
		seenOn: winner.userId.equals(joiner.userId) ? "web" : null,
		silent: true,
	});
	if (houseCut) {
		await CoinflipModel.updateOne(
			{ _id: cf._id },
			{ $set: { houseCut } },
			{ session }
		);
	}
}

/** Notifications (legacy wording and amounts) + activity feed entry. */
async function announceResult(
	cf: CoinflipSecretRow,
	joiner: Party & { name: string; total: number },
	hostWins: boolean,
	now: Date,
	session: mongoose.ClientSession
): Promise<void> {
	const cards = await playerCards([cf.hostId]);
	const hostName = cards.get(String(cf.hostId))?.name || "Unknown player";
	const base = {
		category: "casino" as const,
		createdAt: now,
		payload: { coinflip: cf.number, href: `/casino/coinflips/${cf.number}` },
		title: `Coinflip #${cf.number}`,
	};
	const amount = `$${formatCredits(hostWins ? joiner.total : cf.hostSum)}`;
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
					loserId: String(loserId),
					number: cf.number,
					value: joiner.total + cf.hostSum,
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
		{ number: cf.number, valueCents: joiner.total + cf.hostSum },
		{ now, refId: String(cf._id), refType: "Coinflip", session }
	);
}

export async function joinCoinflip(
	actor: Actor,
	number: number,
	itemIds: string[]
): Promise<JoinResult> {
	const ids = validateItemIds(itemIds);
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
				number: cf.number,
				participantSum: cf.participantSum ?? 0,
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
		// The stake of a banned host stays where it is: nobody joins after
		// the ban (../core/bans.ts).
		await assertNotBanned(
			{ steamId: actor.steamId, userId },
			[{ steamId: cf.hostSteamId, userId: cf.hostId }],
			new Date(),
			session
		);
		const items = await holdStakeItems(
			userId,
			ids,
			{ refId: cf._id, refType: "Coinflip" },
			session
		);
		const total = items.reduce((s, i) => s + i.price, 0);
		if (!isWithinJoinRange(cf.hostSum, total)) {
			const range = joinRange(cf.hostSum);
			throw new CoinflipError(
				"RANGE",
				`Your deposit must be between $${formatCredits(range.min)} and $${formatCredits(range.max)}.`,
				400
			);
		}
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
					participantSum: total,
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
		await CoinflipItemModel.insertMany(toItemDocs(items, cf._id, now), {
			session,
		});

		await settlePot(
			cf,
			total,
			{ steamId: actor.steamId, userId },
			winner,
			session
		);
		await announceResult(
			cf,
			{ name: actor.name, steamId: actor.steamId, total, userId },
			hostWins,
			now,
			session
		);
		return {
			number: cf.number,
			participantSum: total,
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
 * → 409 ENDED) or finds no flip (join → 404). Its items return to the host's
 * inventory.
 */
export async function cancelCoinflip(
	actor: Actor,
	number: number
): Promise<CancelCoinflipResult> {
	const userId = new mongoose.Types.ObjectId(String(actor.userId));
	return await withTransaction(async (session) => {
		const cf = await CoinflipModel.findOne({ number })
			.select("_id hostId ended participantId")
			.session(session)
			.lean<{
				_id: mongoose.Types.ObjectId;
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
		const returned = await returnStake(
			{ refId: cf._id, refType: "Coinflip" },
			session
		);
		await CoinflipItemModel.deleteMany({ coinflipId: cf._id }, { session });
		return { number, returned };
	}).finally(invalidateCoinflipReads);
}

/** Open coinflips older than this are cancelled by the expiry job. */
export const COINFLIP_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;

/** Job body: cancel every open coinflip nobody joined within the expiry window. */
export async function expireOpenCoinflips(
	now = new Date()
): Promise<{ expired: number }> {
	const stale = await CoinflipModel.find({
		createdAt: { $lte: new Date(now.getTime() - COINFLIP_EXPIRY_MS) },
		ended: false,
		participantId: null,
	})
		.select("number hostId hostSteamId")
		.limit(500)
		.lean<
			{
				hostId: mongoose.Types.ObjectId;
				hostSteamId: string;
				number: number;
			}[]
		>();
	let expired = 0;
	for (const cf of stale) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction per flip
			await cancelCoinflip(
				{ name: "", steamId: cf.hostSteamId, userId: cf.hostId },
				cf.number
			);
			expired += 1;
		} catch (error) {
			// Joined meanwhile → nothing to expire.
			if (!(error instanceof CoinflipError)) {
				throw error;
			}
		}
	}
	return { expired };
}

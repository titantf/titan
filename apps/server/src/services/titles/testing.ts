// Prepared data for the titles suites: players, and the rows each title's
// number is read from. Rows are written with the driver (no Mongoose
// defaults or timestamps), so every time in a test is exactly the one given.
import {
	BanModel,
	CoinflipModel,
	ContractRunModel,
	ForumCommentLikeModel,
	ForumCommentModel,
	GamePlaytimeDayModel,
	ItemDropModel,
	MarketListingModel,
	mongoose,
	PaymentOrderModel,
	PostLikeModel,
	PostModel,
	ProfileModel,
	ShopPurchaseModel,
	SupplyOrderModel,
	UserChallengeModel,
	UserModel,
	XpDayModel,
} from "@hype/db";

const oid = () => new mongoose.Types.ObjectId();

export interface TestPlayer {
	id: string;
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

let seq = 0;

/** A player with a profile. Created later = higher user id. */
export async function makePlayer(
	profile: Record<string, unknown> = {}
): Promise<TestPlayer> {
	seq += 1;
	const userId = oid();
	const steamId = String(76_561_198_420_000_000n + BigInt(seq));
	await ProfileModel.create({
		name: `title-${seq}`,
		steamId,
		userId,
		...profile,
	});
	return { id: String(userId), steamId, userId };
}

type Tuple<T, N extends number, R extends T[] = []> = R["length"] extends N
	? R
	: Tuple<T, N, [...R, T]>;

/** `count` players, created in order (so their user ids are in order). */
export async function makePlayers<N extends number>(
	count: N
): Promise<Tuple<TestPlayer, N>> {
	const players: TestPlayer[] = [];
	for (let i = 0; i < count; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: created in order, so their ids are in order
		players.push(await makePlayer());
	}
	return players as Tuple<TestPlayer, N>;
}

/** An active game ban (the legacy ban table). */
export const banBySteam = (player: TestPlayer, servers?: string[]) =>
	BanModel.collection.insertOne({
		createdAt: new Date(),
		permanent: true,
		reason: "test",
		...(servers ? { servers } : {}),
		steamId: player.steamId,
		userId: player.userId,
	});

/** A site ban (Better Auth `user.banned`). */
export const banOnSite = (player: TestPlayer) =>
	UserModel.collection.insertOne({
		_id: player.userId,
		banned: true,
		email: `${player.steamId}@steam.invalid`,
		name: "banned",
		steamId: player.steamId,
	} as never);

/** A shop gift (Titan Plus, gift card or cart) from one player to another. */
export const gift = (from: TestPlayer, to: TestPlayer, at: Date) =>
	ShopPurchaseModel.collection.insertOne({
		createdAt: at,
		currency: "gems",
		items: [],
		kind: "plus",
		recipientId: to.userId,
		requestId: crypto.randomUUID(),
		total: 100,
		updatedAt: at,
		userId: from.userId,
	});

/**
 * An item that reached `to` as `from`'s gift (#1106): the drops feed's gift
 * row, as a basket egg, a supply order or a birthday gift writes it.
 */
export const itemGift = (
	from: TestPlayer,
	to: TestPlayer,
	at: Date,
	given: { kind?: string; via?: string } = {}
) =>
	ItemDropModel.collection.insertOne({
		createdAt: at,
		gift: {
			at,
			giverId: from.userId,
			kind: given.kind ?? "gift",
			via: given.via ?? "basket-of-eggs",
		},
		how: "gift",
		itemId: oid(),
		userId: to.userId,
	});

/**
 * A supply order from one player for another: the purchase that paid it, and
 * the order, which arrived at `deliveredAt` or was cancelled (null).
 */
export async function supplyGift(
	from: TestPlayer,
	to: TestPlayer,
	orderedAt: Date,
	deliveredAt: Date | null
): Promise<void> {
	const purchaseId = oid();
	await ShopPurchaseModel.collection.insertOne({
		_id: purchaseId,
		createdAt: orderedAt,
		currency: "credits",
		items: [],
		kind: "supply",
		recipientId: to.userId,
		requestId: crypto.randomUUID(),
		total: 100,
		updatedAt: orderedAt,
		userId: from.userId,
	});
	await SupplyOrderModel.collection.insertOne({
		buyerId: from.userId,
		...(deliveredAt ? { deliveredAt } : {}),
		orderedAt,
		purchaseId,
		recipientId: to.userId,
		status: deliveredAt ? "delivered" : "cancelled",
	});
}

/** A gift card bought through Polar for `to` (null: for yourself). */
export const giftCard = (
	from: TestPlayer,
	to: TestPlayer | null,
	at: Date,
	status = "fulfilled"
) =>
	PaymentOrderModel.collection.insertOne({
		fulfilledAt: at,
		fulfilment: to ? { recipientId: to.id } : {},
		polarOrderId: crypto.randomUUID(),
		slug: "giftcard",
		status,
		userId: from.userId,
	});

/** A shop purchase for yourself (no recipient). */
export const purchase = (player: TestPlayer, at: Date) =>
	ShopPurchaseModel.collection.insertOne({
		createdAt: at,
		currency: "credits",
		items: [],
		kind: "item",
		requestId: crypto.randomUUID(),
		total: 100,
		updatedAt: at,
		userId: player.userId,
	});

/** A day of XP: `gameXp` earned in game, `xp` in total (packs and the book included). */
export const xpDay = (
	player: TestPlayer,
	date: string,
	gameXp: number,
	xp = gameXp
) =>
	XpDayModel.collection.insertOne({
		date,
		gameXp,
		steamId: player.steamId,
		xp,
	});

/** A day of play: seconds on RED and BLU, of which `afk` were AFK, plus spectating. */
export const playDay = (
	player: TestPlayer,
	day: string,
	seconds: { afk?: number; blu?: number; red?: number; spectator?: number }
) => {
	const { afk = 0, blu = 0, red = 0, spectator = 0 } = seconds;
	return GamePlaytimeDayModel.collection.insertOne({
		afk,
		blu,
		day,
		expiresAt: new Date(Date.now() + 40 * 86_400_000),
		red,
		spectator,
		steamId: player.steamId,
		total: red + blu + spectator,
		userId: player.userId,
	});
};

export const contractDone = (player: TestPlayer, at: Date) =>
	ContractRunModel.collection.insertOne({
		completedAt: at,
		contractId: oid(),
		status: "rewarded",
		steamId: player.steamId,
		userId: player.userId,
	});

export const challengeDone = (player: TestPlayer, at: Date) =>
	UserChallengeModel.collection.insertOne({
		challengeId: oid(),
		completedAt: at,
		setId: oid(),
		status: "completed",
		steamId: player.steamId,
		userId: player.userId,
	});

export const marketSale = (seller: TestPlayer, buyer: TestPlayer, at: Date) =>
	MarketListingModel.collection.insertOne({
		buyerId: buyer.userId,
		closedAt: at,
		itemId: oid(),
		price: 100,
		sellerId: seller.userId,
		status: "sold",
	});

let flips = 0;

/** A finished coinflip `winner` won against `loser` (either of them may be the host). */
export const coinflipWon = (
	winner: TestPlayer,
	loser: TestPlayer,
	at: Date,
	winnerHosts = true
) => {
	flips += 1;
	const host = winnerHosts ? winner : loser;
	const joiner = winnerHosts ? loser : winner;
	return CoinflipModel.collection.insertOne({
		createdAt: at,
		ended: true,
		endedAt: at,
		hash: `hash-${flips}`,
		hostId: host.userId,
		hostSide: 0,
		number: 1_000_000 + flips,
		participantId: joiner.userId,
		participantSide: 1,
		publicSeed: "seed",
		serverSeed: "secret",
		win: 0,
		winnerId: winner.userId,
	});
};

/** An activity post by `author`; returns its id for `likePost`. */
export async function post(
	author: TestPlayer,
	fields: Record<string, unknown> = {}
) {
	const _id = oid();
	await PostModel.collection.insertOne({
		_id,
		authorId: author.userId,
		createdAt: new Date(),
		deleted: 0,
		kind: "user",
		message: "",
		...fields,
	});
	return _id;
}

export const likePost = (
	postId: mongoose.Types.ObjectId,
	liker: TestPlayer,
	at: Date
) =>
	PostLikeModel.collection.insertOne({
		createdAt: at,
		postId,
		userId: liker.userId,
	});

/** A forum reply by `author`; returns its id for `likeReply`. */
export async function reply(
	author: TestPlayer,
	fields: Record<string, unknown> = {}
) {
	const _id = oid();
	await ForumCommentModel.collection.insertOne({
		_id,
		authorId: author.userId,
		createdAt: new Date(),
		deleted: 0,
		message: "",
		steamId: author.steamId,
		threadId: oid(),
		...fields,
	});
	return _id;
}

export const likeReply = (
	commentId: mongoose.Types.ObjectId,
	liker: TestPlayer,
	at: Date
) =>
	ForumCommentLikeModel.collection.insertOne({
		commentId,
		createdAt: at,
		userId: liker.userId,
	});

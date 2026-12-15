// Coinflip read models (legacy load_coinflips*.php, view_coinflip.php,
// get_coinflip_status.php, get_latest_coinflipid.php, load_coinflips_fair.php).

import type {
	CoinflipDetail,
	CoinflipLobby,
	CoinflipStatus,
	CoinflipSummary,
	CoinflipVerification,
	ItemView,
} from "@hype/contracts/coinflip";
import type { CursorPage } from "@hype/contracts/pagination";
import {
	CoinflipItemModel,
	CoinflipModel,
	type CoinflipSide,
	type mongoose,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";

import { joinRange, SIDE_NAMES } from "./coinflips";
import { coinflipHash } from "./fair";
import { sharedRead } from "./read-cache";
import { cardFor, playerCards } from "./users";

export const RECENT_CLOSED = 5;

interface CoinflipRow {
	_id: mongoose.Types.ObjectId;
	createdAt: Date;
	ended: boolean;
	endedAt?: Date | null;
	hash: string;
	hostId: mongoose.Types.ObjectId;
	hostSide: CoinflipSide;
	hostSteamId: string;
	hostSum: number;
	houseCut?: { price: number } | null;
	number: number;
	participantId?: mongoose.Types.ObjectId | null;
	participantSide: CoinflipSide;
	participantSteamId?: string | null;
	participantSum: number;
	publicSeed: string;
	serverSeed?: string;
	win?: CoinflipSide;
	winnerId?: mongoose.Types.ObjectId | null;
	winnerSteamId?: string | null;
}

interface ItemRow {
	_id: mongoose.Types.ObjectId;
	coinflipId: mongoose.Types.ObjectId;
	description: string;
	image: string;
	name: string;
	price: number;
	quality: string;
	userId: mongoose.Types.ObjectId;
}

const itemView = (i: ItemRow): ItemView => ({
	description: i.description,
	id: String(i._id),
	image: i.image,
	name: i.name,
	price: i.price,
	quality: i.quality,
});

async function summarize(
	rows: CoinflipRow[]
): Promise<(CoinflipSummary & { participantItems: ItemView[] })[]> {
	if (rows.length === 0) {
		return [];
	}
	const items = await CoinflipItemModel.find({
		coinflipId: { $in: rows.map((r) => r._id) },
	})
		.sort({ price: -1 })
		.lean<ItemRow[]>();
	const cards = await playerCards(
		rows.flatMap((r) => [r.hostId, r.participantId, r.winnerId])
	);
	return rows.map((r) => {
		const mine = items.filter((i) => i.coinflipId.equals(r._id));
		return {
			createdAt: createdIsoOf(r),
			ended: r.ended,
			endedAt: r.endedAt ? r.endedAt.toISOString() : null,
			hash: r.hash,
			host: cardFor(cards, r.hostId, r.hostSteamId),
			hostItems: mine.filter((i) => i.userId.equals(r.hostId)).map(itemView),
			hostSide: r.hostSide,
			hostSum: r.hostSum,
			id: String(r._id),
			joinRange: joinRange(r.hostSum),
			number: r.number,
			participant: cardFor(cards, r.participantId, r.participantSteamId ?? ""),
			participantItems: r.participantId
				? mine
						.filter((i) =>
							i.userId.equals(r.participantId as mongoose.Types.ObjectId)
						)
						.map(itemView)
				: [],
			participantSide: r.participantSide,
			participantSum: r.participantSum,
			total: r.hostSum + r.participantSum,
			winner: cardFor(cards, r.winnerId, r.winnerSteamId ?? ""),
			winningSide: r.ended && r.win ? r.win : null,
		};
	});
}

const stripParticipantItems = ({
	participantItems: _,
	...rest
}: CoinflipSummary & { participantItems: ItemView[] }): CoinflipSummary => rest;

/**
 * Lobby: every open coinflip (newest first) + the 5 most recent closed ones.
 * The same for every viewer → shared micro-cache (see ./read-cache).
 */
export function getLobby(): Promise<CoinflipLobby> {
	return sharedRead("lobby", loadLobby);
}

async function loadLobby(): Promise<CoinflipLobby> {
	const [open, recent, latest] = await Promise.all([
		CoinflipModel.find({ ended: false })
			.sort({ createdAt: -1 })
			.limit(500)
			.lean<CoinflipRow[]>(),
		CoinflipModel.find({ ended: true })
			.select("+win")
			.sort({ number: -1 })
			.limit(RECENT_CLOSED)
			.lean<CoinflipRow[]>(),
		getLatestNumber(),
	]);
	const [openViews, recentViews] = await Promise.all([
		summarize(open),
		summarize(recent),
	]);
	return {
		latest,
		open: openViews.map(stripParticipantItems),
		recent: recentViews.map(stripParticipantItems),
	};
}

/** Open coinflips created after `after` (legacy load_new_coinflips.php). */
export async function getOpenSince(after: number): Promise<{
	items: CoinflipSummary[];
	latest: number;
}> {
	const rows = await CoinflipModel.find({
		ended: false,
		number: { $gt: after },
	})
		.sort({ number: -1 })
		.limit(200)
		.lean<CoinflipRow[]>();
	const items = (await summarize(rows)).map(stripParticipantItems);
	return { items, latest: Math.max(after, ...items.map((i) => i.number)) };
}

/** Status of the given flips (legacy get_coinflip_status.php). */
export async function getStatuses(
	numbers: number[]
): Promise<CoinflipStatus[]> {
	const rows = await CoinflipModel.find({ number: { $in: numbers } })
		.select("+win number ended winnerSteamId")
		.lean<CoinflipRow[]>();
	return rows.map((r) => ({
		ended: r.ended,
		number: r.number,
		winnerSteamId: r.ended ? (r.winnerSteamId ?? null) : null,
		winningSide: r.ended && r.win ? r.win : null,
	}));
}

/** MAX(number) (legacy get_latest_coinflipid.php). */
export async function getLatestNumber(): Promise<number> {
	const doc = await CoinflipModel.findOne()
		.sort({ number: -1 })
		.select("number")
		.lean<{ number: number }>();
	return doc?.number ?? 0;
}

/** One coinflip with both sides (legacy view_coinflip.php). Seeds revealed once ended. */
export async function getCoinflip(
	number: number
): Promise<CoinflipDetail | null> {
	const row = await CoinflipModel.findOne({ number })
		.select("+win +serverSeed")
		.lean<CoinflipRow>();
	if (!row) {
		return null;
	}
	const [view] = await summarize([row]);
	if (!view) {
		return null;
	}
	return {
		...view,
		publicSeed: row.publicSeed,
		serverSeed: row.ended ? (row.serverSeed ?? null) : null,
	};
}

/** Ended coinflips, newest first (legacy load_coinflips_history.php, cursor-paginated). */
export async function getHistory(
	cursor: string | undefined,
	limit: number
): Promise<CursorPage<CoinflipSummary>> {
	const rows = await CoinflipModel.find({
		ended: true,
		...cursorFilter(cursor, "number", -1),
	})
		.select("+win")
		.sort([
			["number", -1],
			["_id", -1],
		])
		.limit(limit + 1)
		.lean<CoinflipRow[]>();
	const page = cursorPage(rows, limit, (r) => ({ id: r._id, v: r.number }));
	return {
		items: (await summarize(page.items)).map(stripParticipantItems),
		nextCursor: page.nextCursor,
	};
}

/** Provably-fair lookup by hash, ended flips only (legacy load_coinflips_fair.php). */
export async function verifyCoinflip(
	hash: string
): Promise<CoinflipVerification | null> {
	const row = await CoinflipModel.findOne({ ended: true, hash })
		.select("+win +serverSeed")
		.lean<CoinflipRow>();
	if (!(row?.serverSeed && row.win)) {
		return null;
	}
	const cards = await playerCards([row.winnerId]);
	const computedHash = coinflipHash(row.serverSeed, row.win, row.publicSeed);
	return {
		computedHash,
		createdAt: createdIsoOf(row),
		endedAt: row.endedAt ? row.endedAt.toISOString() : null,
		hash: row.hash,
		matches: computedHash === row.hash,
		number: row.number,
		publicSeed: row.publicSeed,
		serverSeed: row.serverSeed,
		total: row.hostSum + row.participantSum,
		win: row.win,
		winner: cardFor(cards, row.winnerId, row.winnerSteamId ?? ""),
		winningSideName: SIDE_NAMES[row.win],
	};
}

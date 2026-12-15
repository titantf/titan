// Super Jackpot read models (legacy load_superjackpot*.php,
// load_new_superjackpot_items.php, get_latest_superjackpot_itemid.php,
// find_superjackpot_winner.php, load_superjackpot_fair.php).

import type {
	ItemView,
	JackpotCurrent,
	JackpotResult,
	JackpotRound,
	JackpotRoundUpdates,
	JackpotVerification,
	JackpotViewer,
} from "@hype/contracts/coinflip";
import type { CursorPage } from "@hype/contracts/pagination";
import { JackpotItemModel, JackpotModel, mongoose } from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { formatCredits } from "@hype/db/lib/wallet";

import { jackpotHash, nextDrawTime, ticketRanges, winningTicket } from "./fair";
import {
	chanceOf,
	ensureCurrentRound,
	JACKPOT_MAX_ITEMS,
	type JackpotRow,
} from "./jackpot";
import { sharedRead } from "./read-cache";
import { cardFor, playerCards } from "./users";

interface JackpotItemRow {
	_id: mongoose.Types.ObjectId;
	createdAt: Date;
	description: string;
	image: string;
	jackpotId: mongoose.Types.ObjectId;
	name: string;
	price: number;
	quality: string;
	userId: mongoose.Types.ObjectId;
}

const itemView = (i: JackpotItemRow): ItemView => ({
	description: i.description,
	id: String(i._id),
	image: i.image,
	name: i.name,
	price: i.price,
	quality: i.quality,
});

async function roundViews(rows: JackpotRow[]): Promise<JackpotRound[]> {
	if (rows.length === 0) {
		return [];
	}
	const items = await JackpotItemModel.find({
		jackpotId: { $in: rows.map((r) => r._id) },
	})
		.sort({ price: -1 })
		.lean<JackpotItemRow[]>();
	const cards = await playerCards(
		rows.flatMap((r) => [r.winnerId, ...r.participants.map((p) => p.userId)])
	);
	const now = new Date();
	return rows.map((r) => {
		const roundItems = items.filter((i) => i.jackpotId.equals(r._id));
		const ranges = ticketRanges(r.participants);
		const participants = r.participants
			.map((p, idx) => ({
				chance: chanceOf(p.deposit, r.sum),
				deposit: p.deposit,
				firstDepositAt: p.firstDepositAt.toISOString(),
				items: roundItems
					.filter((i) => i.userId.equals(p.userId))
					.map(itemView),
				player: cardFor(cards, p.userId, p.steamId),
				tickets: ranges[idx] ?? { from: 0, to: 0 },
			}))
			.reverse();
		const latest = roundItems.reduce<string | null>((max, i) => {
			const id = String(i._id);
			return !max || id > max ? id : max;
		}, null);
		return {
			createdAt: createdIsoOf(r),
			drawAt: r.drawAt ? r.drawAt.toISOString() : null,
			ended: r.ended,
			endedAt: r.endedAt ? r.endedAt.toISOString() : null,
			hash: r.hash,
			itemCount: r.itemCount,
			latestItemId: latest,
			maxItems: JACKPOT_MAX_ITEMS,
			nextDrawAt: (r.drawAt ?? nextDrawTime(now)).toISOString(),
			participants,
			publicSeed: r.publicSeed,
			round: r.round,
			sum: r.sum,
			winner: cardFor(cards, r.winnerId, r.winnerSteamId ?? ""),
			winnerChance: r.winnerChance ?? null,
			winningTicket: r.ended ? (r.winningTicket ?? null) : null,
		};
	});
}

const viewerState = (
	view: JackpotRound,
	viewerId: string | null
): JackpotViewer | null => {
	if (!viewerId) {
		return null;
	}
	const mine = view.participants.find((p) => p.player?.userId === viewerId);
	return {
		chance: mine?.chance ?? 0,
		deposit: mine?.deposit ?? 0,
		entered: Boolean(mine),
	};
};

/** Current round (legacy load_superjackpot.php). */
export async function getCurrentRound(
	viewerId: string | null
): Promise<JackpotCurrent> {
	// The round is the same for everyone (shared micro-cache); only the
	// viewer's entry is per request.
	const view = await sharedRead("jackpot-current", async () => {
		const row = await ensureCurrentRound();
		const [current] = await roundViews([row]);
		if (!current) {
			throw new Error("unreachable");
		}
		return current;
	});
	return { round: view, viewer: viewerState(view, viewerId) };
}

/**
 * Poll a round (legacy load_new_superjackpot_items.php + get_latest_superjackpot_itemid.php):
 * deposits after `after` (item id) plus the round summary. `ended` rounds
 * include the result so the client can show the winner.
 */
export async function getRoundUpdates(
	round: number,
	after: string | undefined,
	viewerId: string | null
): Promise<JackpotRoundUpdates | null> {
	const row = await JackpotModel.findOne({ round }).lean<JackpotRow>();
	if (!row) {
		return null;
	}
	const [view] = await roundViews([row]);
	if (!view) {
		return null;
	}
	const newItems = await JackpotItemModel.find({
		jackpotId: row._id,
		...(after && mongoose.Types.ObjectId.isValid(after)
			? { _id: { $gt: new mongoose.Types.ObjectId(after) } }
			: {}),
	})
		.sort({ _id: 1 })
		.limit(JACKPOT_MAX_ITEMS)
		.lean<JackpotItemRow[]>();
	const cards = await playerCards(newItems.map((i) => i.userId));
	return {
		items: newItems.map((i) => ({
			...itemView(i),
			createdAt: createdIsoOf(i),
			player: cardFor(cards, i.userId),
		})),
		round: view,
		viewer: viewerState(view, viewerId),
	};
}

/** Winner announcement (legacy find_superjackpot_winner.php). */
export async function getRoundResult(
	round: number,
	viewerId: string | null
): Promise<JackpotResult | null> {
	const row = await JackpotModel.findOne({ round }).lean<JackpotRow>();
	if (!row) {
		return null;
	}
	if (!(row.ended && row.winnerId)) {
		return {
			chance: 0,
			ended: false,
			message: null,
			round: row.round,
			sum: row.sum,
			winner: null,
			youWon: false,
		};
	}
	const cards = await playerCards([row.winnerId]);
	const winner = cardFor(cards, row.winnerId, row.winnerSteamId ?? "");
	const youWon = viewerId !== null && String(row.winnerId) === viewerId;
	const chance =
		row.winnerChance ??
		chanceOf(
			row.participants.find((p) =>
				p.userId.equals(row.winnerId as mongoose.Types.ObjectId)
			)?.deposit ?? 0,
			row.sum
		);
	return {
		chance,
		ended: true,
		message: `${youWon ? "YOU" : (winner?.name ?? "Someone")} ${youWon ? "have" : "has"} won the $${formatCredits(row.sum)} jackpot with a ${chance.toFixed(2)}% chance of winning!`,
		round: row.round,
		sum: row.sum,
		winner,
		youWon,
	};
}

/** Ended rounds newest first (legacy load_superjackpot_history.php, cursor-paginated). */
export async function getJackpotHistory(
	cursor: string | undefined,
	limit: number
): Promise<CursorPage<JackpotRound>> {
	const rows = await JackpotModel.find({
		ended: true,
		...cursorFilter(cursor, "round", -1),
	})
		.sort([
			["round", -1],
			["_id", -1],
		])
		.limit(limit + 1)
		.lean<JackpotRow[]>();
	const page = cursorPage(rows, limit, (r) => ({ id: r._id, v: r.round }));
	return { items: await roundViews(page.items), nextCursor: page.nextCursor };
}

/** Provably-fair lookup by hash, ended rounds only (legacy load_superjackpot_fair.php). */
export async function verifyJackpot(
	hash: string
): Promise<JackpotVerification | null> {
	const row = await JackpotModel.findOne({ ended: true, hash })
		.select("+serverSeed +winningFactor")
		.lean<JackpotRow>();
	if (!(row?.serverSeed && row.winningFactor && row.winnerId)) {
		return null;
	}
	const cards = await playerCards([row.winnerId]);
	const computedHash = jackpotHash(
		row.serverSeed,
		row.publicSeed,
		row.round,
		row.winningFactor
	);
	return {
		computedHash,
		createdAt: createdIsoOf(row),
		endedAt: row.endedAt ? row.endedAt.toISOString() : null,
		hash: row.hash,
		matches: computedHash === row.hash,
		publicSeed: row.publicSeed,
		round: row.round,
		serverSeed: row.serverSeed,
		sum: row.sum,
		winner: cardFor(cards, row.winnerId, row.winnerSteamId ?? ""),
		winningFactor: row.winningFactor,
		winningTicket: winningTicket(row.sum, row.winningFactor),
	};
}

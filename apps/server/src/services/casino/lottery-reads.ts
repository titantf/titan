// Lottery read models (legacy load_lottery.php, update_lottery.php,
// get_ticket_status.php, load_lottery_history.php, lottery fair page).
import type { HistorySort, WonWho } from "@hype/contracts/casino-history";
import {
	LOTTERY_RULES,
	LotteryItemModel,
	LotteryModel,
	LotteryTicketModel,
	mongoose,
} from "@hype/db";
import { verifySeed } from "@hype/db/lib/fair";

import {
	allOf,
	LIST_SEARCH_MAX_TIME_MS,
	searchWords,
	underSearchCap,
} from "../core/list-search";
import { historyOrder, historySearchFilter } from "../core/list-search-history";
import { searchedRows } from "../core/list-search-total";
import {
	type HistoryViewer,
	isHistoryStaff,
	loadHistoryPlayers,
} from "../inventory/history-players";
import { groupedItemViews } from "./common";
import {
	ensureOpenLottery,
	type LotteryDoc,
	lotteryWinningIndex,
} from "./lottery";
import type { ObjectId } from "./types";

export async function lowestGap(lotteryId: ObjectId): Promise<number> {
	const result = await LotteryTicketModel.aggregate<{ gap: number }>([
		{ $match: { lotteryId } },
		{ $sort: { ticket: 1 } },
		{
			$setWindowFields: {
				output: { prev: { $shift: { by: -1, default: 0, output: "$ticket" } } },
				sortBy: { ticket: 1 },
			},
		},
		{ $match: { $expr: { $gt: [{ $subtract: ["$ticket", "$prev"] }, 1] } } },
		{ $limit: 1 },
		{ $project: { _id: 0, gap: "$prev" } },
	]);
	const [first] = result;
	if (first) {
		return first.gap;
	}
	const max = await LotteryTicketModel.findOne({ lotteryId }, { ticket: 1 })
		.sort({ ticket: -1 })
		.lean();
	return max?.ticket ?? 0;
}

/** Taken numbers within [from, to] with ownership flag (get_ticket_status.php). */
export async function ticketStatus(
	lotteryId: ObjectId | string,
	from: number,
	to: number,
	viewerId?: string | null
) {
	const rows = await LotteryTicketModel.find(
		{ lotteryId, ticket: { $gte: from, $lte: to } },
		{ _id: 0, ticket: 1, userId: 1 }
	)
		.sort({ ticket: 1 })
		.lean();
	return rows.map((r) => ({
		mine: viewerId ? String(r.userId) === viewerId : false,
		ticket: r.ticket,
	}));
}

/* --------------------------------- reads ---------------------------------- */

const publicLottery = (l: LotteryDoc) => ({
	clientSeed: l.clientSeed,
	drawAt: l.drawAt,
	endedAt: l.endedAt ?? null,
	id: String(l._id),
	itemCount: l.itemCount,
	number: l.number,
	pot: l.pot,
	serverSeedHash: l.serverSeedHash,
	startedAt: l.startedAt,
	status: l.status,
	ticketCount: l.ticketCount,
});

/** Pooled items of several lotteries (price = snapshot at pooling time). */
async function lotteryItemsFor(lotteryIds: ObjectId[]) {
	const rows = await LotteryItemModel.find(
		{ lotteryId: { $in: lotteryIds } },
		{ bankItemId: 1, lotteryId: 1, price: 1 }
	).lean();
	return groupedItemViews(
		rows.map((r) => ({
			bankItemId: r.bankItemId,
			group: r.lotteryId,
			price: r.price,
		}))
	);
}

const lotteryItems = async (lotteryId: ObjectId) =>
	(await lotteryItemsFor([lotteryId])).get(String(lotteryId)) ?? [];

/** Current lottery panel + ticket grid (load_lottery.php / update_lottery.php). */
export async function currentLotteryView(viewer?: { id: string } | null) {
	const lottery = await ensureOpenLottery();
	const lowest = await lowestGap(lottery._id);
	const gridStart = lowest + 1;
	const gridEnd = gridStart + LOTTERY_RULES.gridSize - 1;
	const [items, taken, mine] = await Promise.all([
		lotteryItems(lottery._id),
		ticketStatus(lottery._id, gridStart, gridEnd, viewer?.id),
		viewer
			? LotteryTicketModel.countDocuments({
					lotteryId: lottery._id,
					userId: viewer.id,
				})
			: Promise.resolve(0),
	]);
	return {
		/** Chance % = my tickets / all tickets * 100. */
		chance: lottery.ticketCount > 0 ? (mine / lottery.ticketCount) * 100 : 0,
		grid: { end: gridEnd, start: gridStart, taken },
		items,
		lottery: publicLottery(lottery),
		myTickets: mine,
		rules: LOTTERY_RULES,
	};
}

/** The viewer's ticket numbers in a lottery. */
export async function myTickets(lotteryId: string, userId: string) {
	const rows = await LotteryTicketModel.find(
		{ lotteryId, userId },
		{ _id: 0, ticket: 1 }
	)
		.sort({ ticket: 1 })
		.limit(10_000)
		.lean();
	return rows.map((r) => r.ticket);
}

/** Options of the lottery history list (all optional but the page size). */
export interface LotteryHistoryQuery {
	cursor?: string;
	limit: number;
	/** Words naming the winner (name or SteamID) or the lottery number. */
	q?: string;
	sort?: HistorySort;
	/** "won": only lotteries the viewer won (ignored when signed out). */
	who?: WonWho;
}

/** The winners whose name `viewer` may see, so a search finds no other. */
const findableBy =
	(viewer: HistoryViewer | null) => async (ids: ObjectId[]) => {
		if (isHistoryStaff(viewer)) {
			return ids;
		}
		const players = await loadHistoryPlayers(ids, viewer);
		return ids.filter(
			(id) => String(id) === viewer?.id || !players.isPrivate(id)
		);
	};

/**
 * Drawn lotteries (load_lottery_history.php), cursor-paginated. A search adds
 * `total`, the number of matching lotteries. A winner is shown as in the list
 * of the round's players: a private one has no name to others (#4410).
 */
export async function lotteryHistory(
	opts: LotteryHistoryQuery,
	viewer: HistoryViewer | null = null
) {
	const words = searchWords(opts.q);
	const order = historyOrder(opts.sort ?? "newest", opts.cursor);
	const { docs, total } = await underSearchCap(words, async () => {
		const match = allOf(
			{ status: "drawn" },
			opts.who === "won" && viewer
				? { winnerId: new mongoose.Types.ObjectId(viewer.id) }
				: {},
			await historySearchFilter(LotteryModel, words, {
				findable: findableBy(viewer),
				number: "number",
				players: ["winnerId"],
			})
		);
		return await searchedRows(words, opts.cursor, {
			count: () =>
				LotteryModel.countDocuments(match).maxTimeMS(LIST_SEARCH_MAX_TIME_MS),
			rows: () =>
				LotteryModel.find(allOf(match, order.cursor))
					.select("+serverSeed")
					.sort(order.sort)
					.limit(opts.limit + 1)
					.maxTimeMS(LIST_SEARCH_MAX_TIME_MS)
					.lean<LotteryDoc[]>(),
		});
	});
	const page = order.page(docs, opts.limit, (l) => l.number);
	const [players, items] = await Promise.all([
		loadHistoryPlayers(
			page.items.map((r) => r.winnerId),
			viewer
		),
		lotteryItemsFor(page.items.map((r) => r._id)),
	]);
	return {
		items: page.items.map((l) => ({
			...publicLottery(l),
			items: items.get(String(l._id)) ?? [],
			mine: Boolean(l.winnerId) && String(l.winnerId) === viewer?.id,
			rolledOver: Boolean(l.rolledOverTo),
			serverSeed: l.legacyId === undefined ? l.serverSeed : null,
			winner: players.get(l.winnerId),
			winningTicket: l.winningTicket ?? null,
		})),
		nextCursor: page.nextCursor,
		...total,
	};
}

/** Provably-fair verification of a drawn lottery by its server seed hash. */
export async function verifyLottery(
	hash: string,
	viewer: HistoryViewer | null = null
) {
	const l = await LotteryModel.findOne({ serverSeedHash: hash.toLowerCase() })
		.select("+serverSeed")
		.lean<LotteryDoc>();
	if (!l) {
		return { found: false as const };
	}
	if (l.status !== "drawn") {
		return { ended: false as const, found: true as const, number: l.number };
	}
	const players = await loadHistoryPlayers([l.winnerId], viewer);
	const index =
		l.ticketCount > 0
			? lotteryWinningIndex(l.serverSeed, l.clientSeed, l.number, l.ticketCount)
			: null;
	return {
		clientSeed: l.clientSeed,
		ended: true as const,
		found: true as const,
		number: l.number,
		pot: l.pot,
		serverSeed: l.serverSeed,
		serverSeedHash: l.serverSeedHash,
		ticketCount: l.ticketCount,
		valid: verifySeed(l.serverSeed, l.serverSeedHash),
		winner: players.get(l.winnerId),
		winningIndex: index,
		winningTicket: l.winningTicket ?? null,
	};
}

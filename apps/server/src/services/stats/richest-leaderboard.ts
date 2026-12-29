// Richest board (#107): players by net worth, the in-game `!networth` figure
// (credits plus the store value of every item they own, in cents).
//
// The item side prices every inventory in the game, which is far too slow for
// a request (6.4M inventory rows on 20 Dec 2026: the first version joined each
// row to its store item and ran past the 60 s request limit). So the board is
// worked out by the `richest-board` job (jobs/pkg-stats.ts) at most once an
// hour, stored as a statistics snapshot, and the route only reads that.
//
// Item value of every player: small aggregates over the {itemId, userId,
// quantity} index, a few items of the same price in each, summed per player
// here, with no join. The job rests after each one, so requests get their turn.
// Candidates are then:
// - the CANDIDATES players with the most credits (Profile {credits} sort), and
// - the CANDIDATES players whose items are worth the most.
// A player outside both lists has less credits than the last of the first
// list and less item value than the last of the second, so the board is exact
// as long as the 25th net worth is at least the sum of those two edges; with
// 500 a side that holds by a wide margin. Each shown figure is then
// `netWorth()` itself (services/game/economy/reads.ts), so the board and
// `!networth` agree when the board is worked out.
//
// Players who keep their profile or their inventory private are left out.
// Profile has no {credits} index: the credits side is one top-k sort.
import { setTimeout as sleep } from "node:timers/promises";

import type {
	PlayerRef,
	RichestLeaderboard,
	RichestRow,
} from "@hype/contracts/stats";
import {
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StatisticsSnapshotModel,
	StoreItemModel,
} from "@hype/db";

import { netWorth } from "../game/economy/reads";
import {
	addNameTags,
	PLAYER_PROJECTION,
	type ProfileLean,
	playerRef,
} from "./player-ref";

/** The route serves the stored board from memory for this long. */
export const RICHEST_CACHE_MS = 60_000;
/** The stored board is worked out again once it is this old. */
export const RICHEST_REFRESH_MS = 60 * 60_000;
/** Key of the stored board in statistics_snapshots. */
export const RICHEST_SNAPSHOT_KEY = "leaderboard-richest";
/** Candidates read from each side (most credits, most item value). */
export const CANDIDATES = 500;
/** Rows on the board. */
export const RICHEST_ROWS = 25;
/**
 * Best candidates priced exactly with `netWorth()`, and all of them stored: a
 * player who hides after the job ran leaves the board, and the next moves up.
 */
const PRICED = RICHEST_ROWS * 2;

/** Players who show nothing to others: private profile or private inventory. */
export const PUBLIC_WEALTH = {
	"settings.privateInventory": { $ne: true },
	"settings.privateProfile": { $ne: true },
} as const;

/** A row of a board that is worked out by a job and stored. */
interface StoredRow {
	player: PlayerRef;
	rank: number;
}

/**
 * Which players of these stored rows show their wealth now. The board is up to
 * an hour old, and a player who hides must not wait for the next one (#4345).
 */
export async function publicNow(
	rows: readonly StoredRow[]
): Promise<Set<string>> {
	const steamIds = [...new Set(rows.map(({ player }) => player.steamId))];
	if (steamIds.length === 0) {
		return new Set();
	}
	const profiles = await ProfileModel.find(
		{ ...PUBLIC_WEALTH, steamId: { $in: steamIds } },
		{ _id: 0, steamId: 1 }
	).lean<{ steamId: string }[]>();
	return new Set(profiles.map(({ steamId }) => steamId));
}

/** The first `count` rows of players in `shown`, numbered without a gap. */
export const shownRows = <T extends StoredRow>(
	rows: readonly T[],
	shown: ReadonlySet<string>,
	count: number
): T[] =>
	rows
		.filter(({ player }) => shown.has(player.steamId))
		.slice(0, count)
		.map((row, i) => ({ ...row, rank: i + 1 }));

type UserId = mongoose.Types.ObjectId;

/** A user id as stored on inventory rows: 24 hex characters. */
const OBJECT_ID = /^[0-9a-f]{24}$/i;

const toObjectId = (id: string): UserId => new mongoose.Types.ObjectId(id);

/** One player's quantity of the items of one read (all their rows of them). */
interface ItemOwner {
	_id: UserId;
	quantity: number;
}

/** Items of one price that one read adds up at most. */
const ITEMS_PER_READ = 25;
/** The longest rest after one read. */
const REST_MAX_MS = 2000;

interface PricedItem {
	_id: UserId;
	price: number;
}

/** The items (sorted by price) in groups of one price, `ITEMS_PER_READ` at most. */
function samePriceGroups(
	items: readonly PricedItem[]
): { itemIds: UserId[]; price: number }[] {
	const groups: { itemIds: UserId[]; price: number }[] = [];
	for (const { _id, price } of items) {
		const last = groups.at(-1);
		if (last?.price === price && last.itemIds.length < ITEMS_PER_READ) {
			last.itemIds.push(_id);
		} else {
			groups.push({ itemIds: [_id], price });
		}
	}
	return groups;
}

/**
 * Store value (cents, before rounding) of the items of every player, by user
 * id. The pricing is `!networth`'s: quantity per item times the store price;
 * items with no price add nothing and are not read. Items of the same price
 * are one read: a player who owns ten of them is one row here, not ten. After
 * each read it rests as long as the read took, so it takes twice the time.
 */
export async function allItemValues(
	signal?: AbortSignal
): Promise<Map<string, number>> {
	const items = await StoreItemModel.find(
		{ price: { $gt: 0 } },
		{ _id: 1, price: 1 }
	)
		.sort([
			["price", 1],
			["_id", 1],
		])
		.lean<PricedItem[]>();
	const values = new Map<string, number>();
	for (const { itemIds, price } of samePriceGroups(items)) {
		signal?.throwIfAborted();
		const started = Date.now();
		const owners = InventoryItemModel.aggregate([
			{ $match: { itemId: { $in: itemIds } } },
			{ $group: { _id: "$userId", quantity: { $sum: "$quantity" } } },
		])
			.allowDiskUse(true)
			// On the aggregate: on `.cursor()` it limits the first reply only (#2032).
			.option({ batchSize: 5000 })
			.cursor<ItemOwner>();
		// biome-ignore lint/performance/noAwaitInLoops: one read at a time keeps the 6.4M-row scan light on prod
		for await (const owner of owners) {
			const id = String(owner._id);
			// Rows with no user or a user id that is not an ObjectId (old
			// imports) belong to no profile; converting them broke the job.
			if (!OBJECT_ID.test(id)) {
				continue;
			}
			values.set(id, (values.get(id) ?? 0) + owner.quantity * price);
		}
		const rest = Math.min(Date.now() - started, REST_MAX_MS);
		await sleep(rest, undefined, { signal });
	}
	return values;
}

interface Candidate {
	credits: number;
	items: number;
	profile: ProfileLean;
}

/** Board order: more net worth first, then the lower steamId. */
export function byNetWorth(
	a: { steamId: string; totalCents: number },
	b: { steamId: string; totalCents: number }
): number {
	if (a.totalCents !== b.totalCents) {
		return b.totalCents - a.totalCents;
	}
	if (a.steamId === b.steamId) {
		return 0;
	}
	return a.steamId < b.steamId ? -1 : 1;
}

/** User ids with the most item value first (then the lower id). */
function mostItemValue(values: Map<string, number>, count: number): string[] {
	return [...values.entries()]
		.sort((a, b) => {
			if (a[1] !== b[1]) {
				return b[1] - a[1];
			}
			return a[0] < b[0] ? -1 : 1;
		})
		.slice(0, count)
		.map(([id]) => id);
}

/** The candidates (see the top of the file) with their credits and item value. */
async function candidates(signal?: AbortSignal): Promise<Candidate[]> {
	const values = await allItemValues(signal);
	// Read before the privacy filter, so twice the candidates: the private
	// ones are dropped below.
	const richInItems = mostItemValue(values, CANDIDATES * 2);
	const [byCredits, itemOwners] = await Promise.all([
		ProfileModel.find({ ...PUBLIC_WEALTH, credits: { $gt: 0 } })
			.sort([
				["credits", -1],
				["_id", 1],
			])
			.limit(CANDIDATES)
			.select({ ...PLAYER_PROJECTION, credits: 1 })
			.lean<ProfileLean[]>(),
		richInItems.length > 0
			? ProfileModel.find({
					...PUBLIC_WEALTH,
					userId: { $in: richInItems.map((id) => toObjectId(id)) },
				})
					.select({ ...PLAYER_PROJECTION, credits: 1 })
					.lean<ProfileLean[]>()
			: [],
	]);
	const kept = itemOwners
		.sort(
			(a, b) =>
				(values.get(String(b.userId)) ?? 0) -
				(values.get(String(a.userId)) ?? 0)
		)
		.slice(0, CANDIDATES);
	const all = new Map<string, ProfileLean>();
	for (const p of [...byCredits, ...kept]) {
		all.set(String(p.userId), p);
	}
	return [...all.values()].map((profile) => ({
		credits: profile.credits ?? 0,
		items: values.get(String(profile.userId)) ?? 0,
		profile,
	}));
}

/**
 * Works the board out with its spare rows (uncached; the `richest-board` job
 * runs it).
 */
export async function computeRichest(
	now = new Date(),
	signal?: AbortSignal
): Promise<RichestLeaderboard> {
	const best = (await candidates(signal))
		.map((c) => ({
			profile: c.profile,
			steamId: c.profile.steamId,
			totalCents: c.credits + Math.round(c.items),
		}))
		.sort(byNetWorth)
		.slice(0, PRICED);
	const rows: { profile: ProfileLean; row: RichestRow }[] = [];
	for (const c of best) {
		signal?.throwIfAborted();
		// These are the largest inventories of the game: all 50 at once held the
		// database for seconds (#1459), and nobody waits for the job.
		// biome-ignore lint/performance/noAwaitInLoops: one inventory at a time
		const worth = await netWorth(c.steamId);
		if (worth) {
			rows.push({
				profile: c.profile,
				row: {
					creditsCents: worth.creditsCents,
					itemsCents: worth.itemsCents,
					player: playerRef(c.profile),
					rank: 0,
					totalCents: worth.totalCents,
				},
			});
		}
	}
	const top = rows.sort((a, b) =>
		byNetWorth(
			{ steamId: a.profile.steamId, totalCents: a.row.totalCents },
			{ steamId: b.profile.steamId, totalCents: b.row.totalCents }
		)
	);
	top.forEach((r, i) => {
		r.row.rank = i + 1;
	});
	await addNameTags(
		top.map((r) => ({ player: r.row.player, profile: r.profile }))
	);
	return { computedAt: now.toISOString(), items: top.map((r) => r.row) };
}

/** A stored board younger than RICHEST_REFRESH_MS is kept. */
const isFresh = (at: Date, now: Date): boolean =>
	now.getTime() - at.getTime() < RICHEST_REFRESH_MS;

/**
 * The `richest-board` job: works the board out and stores it, unless the
 * stored one is younger than RICHEST_REFRESH_MS. Re-runs are harmless.
 */
export async function refreshRichest(
	now = new Date(),
	signal?: AbortSignal
): Promise<{ durationMs: number; refreshed: boolean; rows: number }> {
	const held = await StatisticsSnapshotModel.findOne(
		{ key: RICHEST_SNAPSHOT_KEY },
		{ generatedAt: 1 }
	).lean();
	if (held && isFresh(held.generatedAt, now)) {
		return { durationMs: 0, refreshed: false, rows: 0 };
	}
	const started = Date.now();
	const board = await computeRichest(now, signal);
	const durationMs = Date.now() - started;
	await StatisticsSnapshotModel.updateOne(
		{ key: RICHEST_SNAPSHOT_KEY },
		{ $set: { data: board, durationMs, generatedAt: now } },
		{ upsert: true }
	);
	return { durationMs, refreshed: true, rows: board.items.length };
}

/**
 * The stored board, without the players who hide their profile or inventory
 * since. Before the job's first run it is empty (the job runs at each API
 * start when nothing is stored, so only for a few minutes, once).
 */
export async function readRichest(
	now = new Date()
): Promise<RichestLeaderboard> {
	const held = await StatisticsSnapshotModel.findOne(
		{ key: RICHEST_SNAPSHOT_KEY },
		{ data: 1 }
	).lean();
	if (!held) {
		return { computedAt: now.toISOString(), items: [] };
	}
	const { computedAt, items } = held.data as RichestLeaderboard;
	return {
		computedAt,
		items: shownRows(items, await publicNow(items), RICHEST_ROWS),
	};
}

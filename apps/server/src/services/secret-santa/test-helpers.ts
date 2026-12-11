// Shared setup of the Secret Santa test files: players, catalogue items, an
// event on the default 2026 schedule (tests pass their own `now`), and the
// item census every conservation check uses.
import { afterAll, beforeAll } from "bun:test";

import {
	InventoryItemModel,
	MarketListingModel,
	mongoose,
	ProfileModel,
	SecretSantaEntryModel,
	SecretSantaEventModel,
	SecretSantaParcelModel,
	ServerPlaytimeModel,
	StoreItemModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import type { EntryDoc, EventDoc, SantaActor } from "./common";
import { SantaError } from "./common";
import { confirmEntry, saveEntry } from "./entries";
import { runMatch } from "./matching";
import { wrapGift } from "./parcels";
import { createEvent } from "./schedule";

export type Oid = mongoose.Types.ObjectId;

/** Per-item minimum of the test events: $5.00. */
export const TEST_MIN_CENTS = 500;
/** Level 12 on the level curve. */
export const GOOD_SCORE = 12_000;

/** A moment in December 2026, UTC. */
export const dec = (day: number, hour = 0, minute = 0): Date =>
	new Date(Date.UTC(2026, 11, day, hour, minute));

export function setupSantaDb(): void {
	beforeAll(async () => {
		if (mongoose.connection.readyState === 0) {
			await mongoose.connect(SERVER_TEST_DB_URL);
		} else {
			await mongoose.connection.asPromise();
		}
		await resetTestDatabase();
	}, 60_000);
	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	});
}

/** Run async steps one after another (tests share one database). */
export async function inOrder<T>(
	items: readonly T[],
	run: (item: T, index: number) => Promise<unknown>
): Promise<void> {
	for (const [index, item] of items.entries()) {
		// biome-ignore lint/performance/noAwaitInLoops: test steps run one after another
		await run(item, index);
	}
}

/** [0, 1, …, n - 1]. */
export const upTo = (n: number): number[] =>
	Array.from({ length: n }, (_, i) => i);

/** The SantaError code a call ends with, or "OK". */
export const codeOf = async (run: () => Promise<unknown>): Promise<string> => {
	try {
		await run();
	} catch (error) {
		if (error instanceof SantaError) {
			return error.code;
		}
		throw error;
	}
	return "OK";
};

/** Delete every document the Secret Santa tests write (indexes stay). */
export async function wipe(): Promise<void> {
	await clearTestDatabase();
}

let steamSeq =
	76_561_198_100_000_000n + BigInt(Math.floor(Math.random() * 1e6));

export async function makePlayer({
	hours = 20,
	name,
	privateProfile = false,
	score = GOOD_SCORE,
}: {
	hours?: number;
	name?: string;
	privateProfile?: boolean;
	score?: number;
} = {}): Promise<SantaActor> {
	steamSeq += 1n;
	const steamId = String(steamSeq);
	const userId = new mongoose.Types.ObjectId();
	const display = name ?? `player-${steamId.slice(-5)}`;
	await ProfileModel.create({
		avatar: `https://avatars.example/${steamId}.jpg`,
		name: display,
		score,
		settings: { privateProfile },
		steamId,
		userId,
	});
	await ServerPlaytimeModel.create({ steamId, total: hours * 3600 });
	return { name: display, role: "user", steamId, userId: String(userId) };
}

export async function makeItem({
	fn = "",
	name,
	price = 1000,
	quality = "Rare",
}: {
	fn?: string;
	name?: string;
	price?: number;
	quality?: string;
} = {}): Promise<Oid> {
	const item = await StoreItemModel.create({
		function: fn,
		name: name ?? `Item ${new mongoose.Types.ObjectId().toString().slice(-6)}`,
		price,
		quality,
		type: "Trail",
	});
	return item._id;
}

/** Put `count` copies of an item into a player's inventory; returns the row ids. */
export async function give(
	player: SantaActor,
	itemId: Oid,
	count = 1,
	extra: Record<string, unknown> = {}
): Promise<string[]> {
	const rows = await InventoryItemModel.insertMany(
		Array.from({ length: count }, () => ({
			itemId,
			steamId: player.steamId,
			userId: player.userId,
			...extra,
		}))
	);
	return rows.map((r) => String(r._id));
}

export async function makeEvent(
	minItemValueCents = TEST_MIN_CENTS
): Promise<EventDoc> {
	const event = await createEvent(2026, { minItemValueCents });
	if (!event) {
		throw new Error("event exists");
	}
	return event;
}

export const loadEvent = async (): Promise<EventDoc> =>
	(await SecretSantaEventModel.findOne({
		year: 2026,
	}).lean<EventDoc>()) as EventDoc;

export const entryOf = async (player: SantaActor): Promise<EntryDoc | null> =>
	await SecretSantaEntryModel.findOne({
		userId: player.userId,
	}).lean<EntryDoc>();

/** An event with `count` players signed up, confirmed and matched (12 Dec 00:00). */
export async function matchedEvent(
	count: number,
	minItemValueCents = TEST_MIN_CENTS
): Promise<{ event: EventDoc; players: SantaActor[] }> {
	const event = await makeEvent(minItemValueCents);
	const players: SantaActor[] = [];
	await inOrder(upTo(count), async (i) => {
		const player = await makePlayer({ name: `santa-${i}` });
		await saveEntry(
			player,
			GOOD_SCORE,
			{ likes: [], wish: `wish ${i}` },
			dec(5)
		);
		await confirmEntry(player, dec(11, 6));
		players.push(player);
	});
	const result = await runMatch(event._id, dec(12));
	if (result.status !== "matched") {
		throw new Error(`match failed: ${result.status}`);
	}
	return { event: await loadEvent(), players };
}

/** Give `player` `count` copies of a fresh $10.00 item and wrap them (15 Dec). */
export async function wrapOne(
	player: SantaActor,
	count = 1,
	now = dec(15)
): Promise<string[]> {
	const rows = await give(player, await makeItem(), count);
	await wrapGift(player, { card: "", items: rows, paper: "candy" }, now);
	return rows;
}

/** Players in cycle order (each gives to the next). */
export async function inCycleOrder(
	players: SantaActor[]
): Promise<SantaActor[]> {
	const entries = await SecretSantaEntryModel.find({})
		.sort({ order: 1 })
		.lean();
	return entries.map(
		(e) => players.find((p) => p.userId === String(e.userId)) as SantaActor
	);
}

/**
 * Where every item copy is: `inv:<userId>`, `parcel:<id>` (wrapped) or
 * `listing:<id>` (active market listing). Throws when one copy is in two
 * places; the size of the map is the number of copies that exist.
 */
export async function census(): Promise<Map<string, string>> {
	const where = new Map<string, string>();
	const put = (id: string, place: string) => {
		const seen = where.get(id);
		if (seen) {
			throw new Error(`item ${id} is in two places: ${seen} and ${place}`);
		}
		where.set(id, place);
	};
	const [rows, parcels, listings] = await Promise.all([
		InventoryItemModel.find({}, { userId: 1 }).lean(),
		SecretSantaParcelModel.find({ state: "wrapped" }, { items: 1 }).lean(),
		MarketListingModel.find({ status: "active" }, { snapshot: 1 }).lean(),
	]);
	for (const row of rows) {
		put(String(row._id), `inv:${String(row.userId)}`);
	}
	for (const parcel of parcels) {
		for (const item of parcel.items) {
			put(String(item.inventoryItemId), `parcel:${String(parcel._id)}`);
		}
	}
	for (const listing of listings) {
		const snap = (listing.snapshot ?? {}) as { inventoryItemId?: string };
		if (snap.inventoryItemId) {
			put(snap.inventoryItemId, `listing:${String(listing._id)}`);
		}
	}
	return where;
}

/** The inventory row ids a player holds now. */
export async function inventoryOf(player: SantaActor): Promise<string[]> {
	const rows = await InventoryItemModel.find(
		{ userId: player.userId },
		{ _id: 1 }
	).lean();
	return rows.map((r) => String(r._id)).sort();
}

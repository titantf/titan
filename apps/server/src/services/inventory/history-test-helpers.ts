// Shared setup for the item history and drops feed suites (tests only).
import { afterAll, beforeAll, beforeEach } from "bun:test";
import {
	BankItemModel,
	createDb,
	InventoryItemModel,
	ItemHistoryModel,
	MarketListingModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import type { Actor } from "../market/common";
import { getOrCreateSecret } from "../market/trade-partner";
import { sendOffer } from "../market/trades";
import { clearDropsCache } from "./drops-views";
import { grantItems } from "./items";

export type Oid = mongoose.Types.ObjectId;

export interface Player {
	name: string;
	steamId: string;
	userId: Oid;
}

let steamCounter = 76_561_198_500_000_000n;

/** Connect, build indexes once, and start every test from an empty database. */
export function setupHistoryDb(): void {
	beforeAll(async () => {
		await createDb({ DATABASE_URL: SERVER_TEST_DB_URL, NODE_ENV: "test" });
		await resetTestDatabase();
	}, 60_000);
	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	}, 60_000);
	beforeEach(async () => {
		await clearTestDatabase();
		clearDropsCache();
	});
}

export async function makePlayer(
	name: string,
	options: { credits?: number; privateProfile?: boolean } = {}
): Promise<Player> {
	const userId = new mongoose.Types.ObjectId();
	steamCounter += 1n;
	const steamId = String(steamCounter);
	await ProfileModel.create({
		credits: options.credits ?? 0,
		name,
		settings: { privateProfile: options.privateProfile ?? false },
		steamId,
		userId,
	});
	return { name, steamId, userId };
}

export function makeStoreItem(
	fields: {
		function?: string;
		legacyId?: number;
		name?: string;
		price?: number;
		quality?: string;
		type?: string;
	} = {}
) {
	return StoreItemModel.create({
		name: "History Hat",
		price: 1000,
		quality: "Rare",
		...fields,
	});
}

export interface Entry {
	actorId?: Oid;
	at: Date;
	event: string;
	fromUserId?: Oid;
	holderId: Oid | null;
	location: string;
	origin?: string;
	price?: number;
	recorded: boolean;
	refId?: string;
	refType?: string;
	seq: number;
	serial: number;
	sourceItemId?: Oid;
	toUserId?: Oid;
	via?: string;
}

/** A serial's entries, oldest first. */
export const entriesOf = (serial: number) =>
	ItemHistoryModel.find({ serial }).sort({ seq: 1 }).lean<Entry[]>();

/** Every entry about copies of one store item, oldest first per serial. */
export const entriesOfItem = (itemId: Oid) =>
	ItemHistoryModel.find({ itemId })
		.sort([
			["serial", 1],
			["seq", 1],
		])
		.lean<Entry[]>();

export const eventsOf = async (serial: number): Promise<string[]> =>
	(await entriesOf(serial)).map((e) => e.event);

/** The serial on an inventory row (throws when the row or serial is missing). */
export async function serialOfRow(rowId: Oid | string): Promise<number> {
	const row = await InventoryItemModel.findById(rowId, { serial: 1 }).lean();
	if (!row?.serial) {
		throw new Error(`row ${String(rowId)} has no serial`);
	}
	return row.serial;
}

/**
 * Where a serial really is, read from the item collections: the check the
 * conservation tests compare the last history entry with.
 */
export async function whereIs(serial: number): Promise<{
	holderId: string | null;
	location: "inventory" | "bank" | "market" | "gone";
}> {
	const row = await InventoryItemModel.findOne({ serial }).lean();
	if (row) {
		return { holderId: String(row.userId), location: "inventory" };
	}
	const bank = await BankItemModel.findOne({ deleted: false, serial }).lean();
	if (bank) {
		return { holderId: String(bank.userId), location: "bank" };
	}
	const listing = await MarketListingModel.findOne({
		"snapshot.serial": serial,
		status: "active",
	}).lean();
	if (listing) {
		return { holderId: String(listing.sellerId), location: "market" };
	}
	return { holderId: null, location: "gone" };
}

/** The last entry agrees with where the copy is (a hold takes it out of the inventory). */
export async function lastAgrees(serial: number): Promise<boolean> {
	const last = (await entriesOf(serial)).at(-1);
	const real = await whereIs(serial);
	return (
		Boolean(last) &&
		last?.location === real.location &&
		(last.holderId ? String(last.holderId) : null) === real.holderId
	);
}

/* ------------------------------ movement helpers ----------------------------- */

/** A player as the market services take them. */
export const actor = (p: Player): Actor => p;

/** Give `player` one copy (as if unboxed); returns its row id and serial. */
export async function giveCopy(player: Player, itemId: Oid) {
	const [id] = await grantItems(player, itemId, 1, undefined, {
		cause: { origin: "chest" },
	});
	if (!id) {
		throw new Error("nothing granted");
	}
	return { id: String(id), serial: await serialOfRow(id) };
}

/** The inventory row a serial is on now. */
export async function rowIdOf(serial: number): Promise<string> {
	const row = await InventoryItemModel.findOne({ serial }, { _id: 1 }).lean();
	if (!row) {
		throw new Error(`serial ${serial} is not in an inventory`);
	}
	return String(row._id);
}

/** `from` offers `rowIds` to `to` for nothing; returns the offer id. */
export async function sendTrade(
	from: Player,
	to: Player,
	rowIds: string[]
): Promise<string> {
	const secret = await getOrCreateSecret(to.userId);
	const offer = await sendOffer(actor(from), {
		message: "",
		myCredits: 0,
		myGems: 0,
		myItems: rowIds,
		partner: String(to.userId),
		secret,
		theirCredits: 0,
		theirGems: 0,
		theirItems: [],
	});
	return offer.id;
}

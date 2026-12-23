// Shared setup of the inventory service suites (inventory.test.ts,
// inventory-lifecycle.test.ts): the database lifecycle on the local replica
// set (the shared test database, src/testing/db.ts), a fresh owner before
// each test, store items and the owner's credits.
import { afterAll, beforeAll, beforeEach } from "bun:test";

import {
	ActivityModel,
	BankItemModel,
	CollectionSlotModel,
	InventoryItemModel,
	LedgerEntryModel,
	LoadoutSlotModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	ServerLogModel,
	StoreItemModel,
	XpDayModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";
import { testEnvOverride } from "../../testing/test-env";
import { invalidateStoreCatalog } from "./catalog-cache";
import { type HoldRef, holdItems } from "./holds";
import type { Owner } from "./items";

const DB_URL =
	testEnvOverride("INVENTORY_TEST_DATABASE_URL") ??
	// Per-process database: parallel runs (other worktrees, CI shards) never share it.
	SERVER_TEST_DB_URL;

let owner: Owner;
let seq = 0;

/** The owner the current test acts as (a new profile before each test). */
export const currentOwner = (): Owner => owner;

export async function makeItem(fields: Record<string, unknown>) {
	seq += 1;
	const [doc] = await StoreItemModel.create([
		{
			name: `Item ${seq}`,
			quality: "Common",
			type: "Miscellaneous",
			...fields,
		},
	]);
	if (!doc) {
		throw new Error("create failed");
	}
	// The in-process catalogue is up to a minute old: it must know this item.
	invalidateStoreCatalog();
	return doc;
}

export const settle = <T>(promises: Promise<T>[]) =>
	Promise.allSettled(promises);

export const credits = async () =>
	(await ProfileModel.findOne({ userId: owner.userId }).lean())?.credits ?? -1;

/** A game round that holds staked items (a fresh id per call). */
export const holdRef = (refType = "Coinflip"): HoldRef => ({
	refId: new mongoose.Types.ObjectId(),
	refType,
});

/** Stake the owner's inventory rows in a game, in a transaction of its own. */
export const stake = (ids: readonly string[], ref: HoldRef) =>
	withTransaction((session) => holdItems(owner.userId, ids, ref, session));

/**
 * Connects once, empties the inventory collections and creates a fresh owner
 * before each test (register at the top level of a suite).
 */
export function setupInventoryDatabase(): void {
	beforeAll(async () => {
		// Fresh per-process database: no initial drop (a drop that is still
		// pending makes createCollection fail with DatabaseDropPending).
		await mongoose.connect(DB_URL);
		await Promise.all(
			[
				StoreItemModel,
				InventoryItemModel,
				BankItemModel,
				LoadoutSlotModel,
				CollectionSlotModel,
				ProfileModel,
				LedgerEntryModel,
				ServerLogModel,
				NotificationModel,
				ActivityModel,
			].map((m) => m.createCollection().then(() => m.syncIndexes()))
		);
	}, 60_000);

	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	}, 60_000);

	beforeEach(async () => {
		await Promise.all([
			StoreItemModel.deleteMany({}),
			InventoryItemModel.deleteMany({}),
			BankItemModel.deleteMany({}),
			LoadoutSlotModel.deleteMany({}),
			CollectionSlotModel.deleteMany({}),
			ProfileModel.deleteMany({}),
			LedgerEntryModel.deleteMany({}),
			ServerLogModel.deleteMany({}),
			NotificationModel.deleteMany({}),
			ActivityModel.deleteMany({}),
			XpDayModel.deleteMany({}),
		]);
		invalidateStoreCatalog();
		const userId = new mongoose.Types.ObjectId();
		owner = { steamId: "76561197960265729", userId };
		await ProfileModel.create({ steamId: owner.steamId, userId });
	});
}

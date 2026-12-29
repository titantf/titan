// Shared setup of the Chemistry Set service tests (local replica set, the
// shared per-process test database of src/testing/db.ts).
import {
	ChemistryBenchModel,
	ChemistryRecipeModel,
	ChemistrySetProgressModel,
	InventoryItemModel,
	LedgerEntryModel,
	LoadoutSlotModel,
	MarketListingModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	ServerLogModel,
	StoreItemModel,
	TradeItemModel,
	TradeOfferModel,
	TradePostModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";
import type { Owner } from "../inventory/items";
import { grantItems } from "../inventory/testing";
import { findOrCreateSetDefinition } from "./recipes";

const MODELS = [
	StoreItemModel,
	InventoryItemModel,
	LoadoutSlotModel,
	ProfileModel,
	LedgerEntryModel,
	ServerLogModel,
	NotificationModel,
	MarketListingModel,
	ChemistryRecipeModel,
	ChemistrySetProgressModel,
	ChemistryBenchModel,
	TradeItemModel,
	TradeOfferModel,
	TradePostModel,
];

export async function connectTestDb() {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await Promise.all(
		MODELS.map((m) => m.createCollection().then(() => m.syncIndexes()))
	);
}

export async function disconnectTestDb() {
	await clearTestDatabase();
	await mongoose.disconnect();
}

let seq = 0;

/** A fresh player with `gems`. */
export async function makeOwner(gems = 0): Promise<Owner> {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	const steamId = String(76_561_197_960_265_728n + BigInt(seq));
	await ProfileModel.create({ gems, name: `Player ${seq}`, steamId, userId });
	return { steamId, userId };
}

export async function resetTestDb() {
	await Promise.all(MODELS.map((m) => m.collection.deleteMany({})));
}

export async function makeItem(fields: Record<string, unknown> = {}) {
	seq += 1;
	const [doc] = await StoreItemModel.create([
		{
			name: `Skull Charm ${seq}`,
			price: 500,
			quality: "Rare",
			type: "Badge",
			...fields,
		},
	]);
	if (!doc) {
		throw new Error("create failed");
	}
	return doc.toObject();
}

/** Give `owner` an unopened set for `target` in `rarity`; returns its row id. */
export function giveSet(
	owner: Owner,
	target: Awaited<ReturnType<typeof makeItem>>,
	rarity: "Holy" | "Divine" | "Grand" | "Sacred" = "Holy"
): Promise<string> {
	return withTransaction(async (session) => {
		const { set } = await findOrCreateSetDefinition(target, rarity, session);
		const [id] = await grantItems(owner, set._id, 1, session);
		return String(id);
	});
}

/** Give `owner` `n` copies of `itemId`. */
export function giveCopies(owner: Owner, itemId: unknown, n: number) {
	return grantItems(owner, itemId as never, n);
}

export const settle = (promises: Promise<unknown>[]) =>
	Promise.allSettled(promises);

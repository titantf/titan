// Ratchet: item rows are only written by the item gateway, and the item
// history is only ever inserted into. A feature that creates, deletes or
// re-owns an InventoryItem or BankItem itself would move an item without a
// history entry, so this suite reads the server source and fails on any
// write to those models outside the reviewed list below.
//
// To move items in a new feature, call the gateway (services/inventory:
// grantItems, consume, handOver, moveToMarket, the holds…). Do not
// add your file to ALLOWED.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const SRC = join(import.meta.dir, "..", "..");

const WRITE_METHODS = [
	"create",
	"insertMany",
	"insertOne",
	"bulkWrite",
	"bulkSave",
	"deleteOne",
	"deleteMany",
	"findOneAndDelete",
	"findByIdAndDelete",
	"findOneAndRemove",
	"findByIdAndRemove",
	"updateOne",
	"updateMany",
	"findOneAndUpdate",
	"findByIdAndUpdate",
	"replaceOne",
	"findOneAndReplace",
	// The raw driver collection skips mongoose (and the append-only hooks).
	"collection",
];
const MODELS = [
	"InventoryItemModel",
	"BankItemModel",
	"ItemHistoryModel",
	"ItemCounterModel",
];

const CALL_RE = new RegExp(
	`\\b(${MODELS.join("|")})\\s*\\.\\s*(${WRITE_METHODS.join("|")})\\b`,
	"g"
);
const NEW_RE = new RegExp(`\\bnew\\s+(${MODELS.join("|")})\\s*\\(`, "g");

export interface DirectWrite {
	method: string;
	model: string;
}

/** Every write to an item model that `source` makes itself. */
export function findDirectItemWrites(source: string): DirectWrite[] {
	const found: DirectWrite[] = [];
	for (const match of source.matchAll(CALL_RE)) {
		found.push({ method: match[2] ?? "", model: match[1] ?? "" });
	}
	for (const match of source.matchAll(NEW_RE)) {
		found.push({ method: "new", model: match[1] ?? "" });
	}
	return found;
}

/**
 * The reviewed list: file (relative to apps/server/src, forward slashes) to
 * the writes it may make, each with the reason.
 */
const ALLOWED: Record<string, { reason: string; writes: string[] }> = {
	"scripts/backfill-bounty-heads.ts": {
		reason:
			"only reads which indexes exist before the backfill (#52), which gives the heads through the gateway; no item rows",
		writes: ["InventoryItemModel.collection"],
	},
	"scripts/seed-demo/sections/market-browse.ts": {
		reason:
			"demo seed only: dresses a seeded copy as an imported stack with an old copy number (the import's fields, which no route writes); no owner change, create or delete",
		writes: ["InventoryItemModel.updateOne"],
	},
	"scripts/test-weapon.ts": {
		reason:
			"browser tests only, refused in production: puts the kept weapon's details on a copy the gateway just granted; no owner change, create or delete",
		writes: ["InventoryItemModel.updateOne"],
	},
	"services/inventory/item-gateway-adopt.ts": {
		reason: "the gateway (backfill): puts a serial on rows that have none",
		writes: ["InventoryItemModel.bulkWrite", "BankItemModel.bulkWrite"],
	},
	"services/inventory/basket-gift-backfill.ts": {
		reason:
			"one-time backfill (#1106): sets the giver's gift origin on rows of Basket of Eggs and Stack of Chests gifts that have none (its revert puts back the saved value); no owner change, create or delete",
		writes: ["InventoryItemModel.bulkWrite", "BankItemModel.bulkWrite"],
	},
	"services/inventory/collectable-usable-fix.ts": {
		reason:
			"one-time fix (#821): copies of a usable item with a collectable tier point at the plain item they were made from (itemId only, saved first, revert puts it back); no owner change, create or delete",
		writes: ["InventoryItemModel.updateMany", "BankItemModel.updateMany"],
	},
	"services/inventory/item-origin-backfill.ts": {
		reason:
			"one-time backfill (#1053): sets the gift origin, read off the item history, on rows that have none; no owner change, create or delete",
		writes: ["InventoryItemModel.bulkWrite", "BankItemModel.bulkWrite"],
	},
	"services/inventory/item-gateway-book.ts": {
		reason:
			"the gateway for copies in a collection book: an inventory row becomes a held row and back (#1821)",
		writes: [
			"InventoryItemModel.deleteOne",
			"InventoryItemModel.updateOne",
			"BankItemModel.insertMany",
		],
	},
	"services/inventory/item-gateway-hold.ts": {
		reason: "the gateway for copies a game holds",
		writes: [
			"InventoryItemModel.deleteMany",
			"InventoryItemModel.updateMany",
			"InventoryItemModel.insertMany",
			"BankItemModel.insertMany",
			"BankItemModel.updateMany",
			"BankItemModel.bulkWrite",
		],
	},
	"services/inventory/item-gateway-parcel.ts": {
		reason: "the gateway for copies held in a gift parcel (Secret Santa)",
		writes: ["InventoryItemModel.deleteMany", "InventoryItemModel.insertMany"],
	},
	"services/inventory/item-gateway-level.ts": {
		reason:
			"the gateway for the level a copy gains while it is equipped: its level and the XP inside it, in place (#300); no owner change, create or delete",
		writes: ["InventoryItemModel.bulkWrite"],
	},
	"services/inventory/item-gateway-pet.ts": {
		reason:
			"the gateway for the pet on a copy: its food, its name and its XP (#1608), and which pet a pet title is on (#1949), in place; no owner change, create or delete",
		writes: ["InventoryItemModel.updateOne", "InventoryItemModel.updateMany"],
	},
	"services/inventory/item-gateway-restore.ts": {
		reason:
			"the gateway for the kept weapons a break deleted before #1599: a copy comes back as Broken with its `_id`, serial and a history entry",
		writes: ["InventoryItemModel.insertMany"],
	},
	"services/inventory/item-gateway-steam.ts": {
		reason:
			"the gateway for the SteamID64 on a copy: the medals of an account that was moved name its new SteamID64, in place (#246), and the copies a deleted player gave to a prize pool name none (#6339); no owner change, create or delete",
		writes: ["InventoryItemModel.updateMany", "BankItemModel.updateMany"],
	},
	"services/inventory/item-gateway-strange.ts": {
		reason:
			"the gateway for the kill count of a Strange copy: adds kills, or sets the count to 0 when they move to another copy, in place (#316, #1358); no owner change, create or delete",
		writes: ["InventoryItemModel.bulkWrite", "InventoryItemModel.updateOne"],
	},
	"services/inventory/item-gateway-trip.ts": {
		reason:
			"the gateway for pets on an expedition or in a stadium: an inventory row becomes a held row, each with a history entry (#3612, #3613)",
		writes: ["InventoryItemModel.deleteOne", "BankItemModel.insertMany"],
	},
	"services/inventory/item-gateway-unit.ts": {
		reason:
			"the gateway for one unit that is used, sold back or deleted: an old stack stays, one lower (#5051); a single copy ends through endCopy. Also a write that changes nothing but the moment, so that a sale at the same time conflicts (#6699)",
		writes: ["InventoryItemModel.findOneAndUpdate"],
	},
	"services/inventory/item-gateway-upgrade.ts": {
		reason:
			"the gateway for item upgrades: points a copy at a rarer definition of its item (#298) and puts it at a level (#265), in place, with a history entry; no owner change, create or delete",
		writes: ["InventoryItemModel.findOneAndUpdate"],
	},
	"services/inventory/item-gateway-wear.ts": {
		reason:
			"the gateway for the wear of a kept weapon: lowers its durability (also while a game holds it, #3130), sets it after a repair and marks it broken, in place (#1599, #1658)",
		writes: [
			"BankItemModel.updateOne",
			"InventoryItemModel.findOneAndUpdate",
			"InventoryItemModel.updateOne",
		],
	},
	"services/inventory/item-gateway-wrap.ts": {
		reason:
			"the gateway for Gift Wrap presents: wraps and unwraps a row in place (#1351)",
		writes: [
			"InventoryItemModel.findOneAndUpdate",
			"InventoryItemModel.updateOne",
		],
	},
	"services/inventory/item-styles.ts": {
		reason:
			"Item styles: turns one style of a copy its owner holds on or off in place, and gives the title of a new level the look of the one it replaces (#1678)",
		writes: ["InventoryItemModel.updateOne"],
	},
	"services/inventory/tool-items.ts": {
		reason:
			"tool items: sets or removes the paint (#1357) or title size (#1676) of a copy in place, in the transaction that spends the tool",
		writes: ["InventoryItemModel.updateOne"],
	},
	"services/inventory/item-gateway.ts": {
		reason: "the gateway for inventory rows",
		writes: [
			"InventoryItemModel.insertMany",
			"InventoryItemModel.findOneAndDelete",
			"InventoryItemModel.deleteMany",
			"InventoryItemModel.findOneAndUpdate",
			"InventoryItemModel.updateOne",
			"InventoryItemModel.create",
		],
	},
	"services/inventory/item-counter.ts": {
		reason:
			"starts the serial counter once at the legacy baseline ($max, never down); no item rows",
		writes: ["ItemCounterModel.collection"],
	},
	"services/inventory/item-history.ts": {
		reason: "the one writer of the log (insert only) and of the serial counter",
		writes: ["ItemHistoryModel.insertMany", "ItemCounterModel.collection"],
	},
	"services/inventory/items.ts": {
		reason: "the favourite flag: no owner, no create, no delete",
		writes: ["InventoryItemModel.updateOne", "InventoryItemModel.updateMany"],
	},
	"services/inventory/new-copies.ts": {
		reason:
			'clears the owner\'s own "new" marker, and sets it once on older copies (#226): no owner, no create, no delete',
		writes: ["InventoryItemModel.updateMany"],
	},
	"services/inventory/loadout.ts": {
		reason:
			"the equipped (or remembered) slot of rows their owner holds: no owner change",
		writes: [
			"InventoryItemModel.findOneAndUpdate",
			"InventoryItemModel.updateMany",
		],
	},
};

// Test support: suites, their helpers, fixtures and harnesses (only test
// files import them) and testing folders, the top-level src/testing too.
const FIXTURE_RE = /[.-](fixtures?|harness)\.ts$/;
const isTestFile = (path: string): boolean =>
	path.endsWith(".test.ts") ||
	path.endsWith("test-helpers.ts") ||
	FIXTURE_RE.test(path) ||
	`/${path}`.includes("/testing/") ||
	path.endsWith("/testing.ts");

function sourceFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) {
			return sourceFiles(full);
		}
		return entry.name.endsWith(".ts") ? [full] : [];
	});
}

const keyOf = (write: DirectWrite) => `${write.model}.${write.method}`;

describe("item gateway ratchet", () => {
	const files = sourceFiles(SRC)
		.map((full) => ({
			full,
			path: relative(SRC, full).split(sep).join("/"),
		}))
		.filter((file) => !isTestFile(file.path));

	test("no code outside the gateway writes item rows or the item history", () => {
		const offenders: string[] = [];
		for (const file of files) {
			const allowed = new Set(ALLOWED[file.path]?.writes ?? []);
			for (const write of findDirectItemWrites(
				readFileSync(file.full, "utf8")
			)) {
				if (!allowed.has(keyOf(write))) {
					offenders.push(`${file.path}: ${keyOf(write)}`);
				}
			}
		}
		expect(offenders).toEqual([]);
	});

	test("the item history is only inserted into", () => {
		const writes = files.flatMap((file) =>
			findDirectItemWrites(readFileSync(file.full, "utf8"))
				.filter((write) => write.model === "ItemHistoryModel")
				.map((write) => `${file.path}: ${write.method}`)
		);
		expect([...new Set(writes)]).toEqual([
			"services/inventory/item-history.ts: insertMany",
		]);
	});

	test("every allowed write still exists (no stale entries)", () => {
		for (const [path, entry] of Object.entries(ALLOWED)) {
			const found = new Set(
				findDirectItemWrites(readFileSync(join(SRC, path), "utf8")).map(keyOf)
			);
			for (const write of entry.writes) {
				expect(`${path}: ${found.has(write) ? write : "missing"}`).toBe(
					`${path}: ${write}`
				);
			}
		}
	});

	test("the scanner catches a seeded direct write", () => {
		const seeded = [
			"await InventoryItemModel.updateOne({ _id }, { $set: { userId: thief } });",
			"const row = await InventoryItemModel\n\t.create({ itemId, userId });",
			"await db.InventoryItemModel.findOneAndDelete({ _id });",
			"new InventoryItemModel({ itemId }).save();",
			"await BankItemModel.collection.insertOne(doc);",
			"await BankItemModel.updateMany({ userId }, { $set: { userId: other } });",
			"await ItemHistoryModel.deleteMany({ serial });",
			"await ItemHistoryModel.updateOne({ serial }, { $set: { toUserId } });",
		];
		for (const line of seeded) {
			expect(findDirectItemWrites(line).length).toBeGreaterThan(0);
		}
		// Reads are not writes.
		expect(
			findDirectItemWrites(
				"await InventoryItemModel.find({ userId }).lean(); InventoryItemModel.countDocuments({});"
			)
		).toEqual([]);
	});
});

// Chemistry Set bench: start, add, complete, abandon, including the abuse
// cases (wrong owner, races, protected copies, double completion).
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { CHEMISTRY_RULES } from "@hype/contracts/chemistry-rules";
import {
	ChemistrySetProgressModel,
	InventoryItemModel,
	LoadoutSlotModel,
	StoreItemModel,
} from "@hype/db";

import type { Owner } from "../inventory/items";
import { createListing } from "../market/listings";
import { abandonSet, addCopies, completeSet, startSet } from "./bench";
import { countCopies, countEligible } from "./copies";
import type { ChemistryError } from "./errors";
import {
	connectTestDb,
	disconnectTestDb,
	giveCopies,
	giveSet,
	makeItem,
	makeOwner,
	resetTestDb,
	settle,
} from "./test-helpers";
import { getOverview } from "./views";

const NEEDED = CHEMISTRY_RULES.copiesNeeded.Holy;

beforeAll(connectTestDb, 60_000);
afterAll(disconnectTestDb, 60_000);
beforeEach(resetTestDb);

const codeOf = (r: PromiseSettledResult<unknown>) =>
	r.status === "rejected" ? (r.reason as ChemistryError).code : "ok";

async function expectCode(promise: Promise<unknown>, code: string) {
	const error = await promise.then(
		() => null,
		(e: unknown) => e
	);
	expect(error).toBeInstanceOf(Error);
	expect((error as ChemistryError).code).toBe(code);
}

async function startedRun(copies = 0) {
	const owner = await makeOwner();
	const target = await makeItem();
	const setRow = await giveSet(owner, target);
	const run = await startSet(owner, setRow);
	if (copies > 0) {
		await giveCopies(owner, target._id, copies);
	}
	return { owner, run, target };
}

describe("start", () => {
	test("consumes the set row and opens a run", async () => {
		const { owner, run, target } = await startedRun();
		expect(run.added).toBe(0);
		expect(run.needed).toBe(NEEDED);
		expect(run.target.itemId).toBe(String(target._id));
		const overview = await getOverview(owner);
		expect(overview.active).toHaveLength(1);
		expect(overview.unopened).toHaveLength(0);
	});

	test("someone else's set row is not found", async () => {
		const owner = await makeOwner();
		const thief = await makeOwner();
		const setRow = await giveSet(owner, await makeItem());
		await expectCode(startSet(thief, setRow), "ITEM_NOT_FOUND");
	});

	test("a non-set item is refused and kept", async () => {
		const owner = await makeOwner();
		const item = await makeItem();
		const [row] = await giveCopies(owner, item._id, 1);
		await expectCode(startSet(owner, String(row)), "NOT_A_CHEMISTRY_SET");
		expect(await InventoryItemModel.countDocuments({ _id: row })).toBe(1);
	});

	test("one run per target and rarity, even when two starts race", async () => {
		const owner = await makeOwner();
		const target = await makeItem();
		const a = await giveSet(owner, target);
		const b = await giveSet(owner, target);
		const results = await settle([startSet(owner, a), startSet(owner, b)]);
		expect(results.map(codeOf).sort()).toEqual([
			"CHEMISTRY_ALREADY_ACTIVE",
			"ok",
		]);
		expect(await ChemistrySetProgressModel.countDocuments()).toBe(1);
		// The refused set stays in the inventory.
		expect(await InventoryItemModel.countDocuments()).toBe(1);
	});

	test("at most maxActive runs, even when starts race", async () => {
		const owner = await makeOwner();
		const rows: string[] = [];
		for (let i = 0; i < CHEMISTRY_RULES.maxActive + 2; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: setup
			rows.push(await giveSet(owner, await makeItem()));
		}
		const results = await settle(rows.map((r) => startSet(owner, r)));
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(
			CHEMISTRY_RULES.maxActive
		);
		expect(
			results.filter((r) => codeOf(r) === "CHEMISTRY_TOO_MANY_ACTIVE")
		).toHaveLength(2);
	});

	test("a second set from the same stack starts after the first completes", async () => {
		const owner = await makeOwner();
		const target = await makeItem();
		const first = await startSet(owner, await giveSet(owner, target));
		await giveCopies(owner, target._id, NEEDED);
		await addCopies(owner, first.id, NEEDED, false);
		await completeSet(owner, first.id);
		const second = await startSet(owner, await giveSet(owner, target));
		expect(second.added).toBe(0);
	});
});

describe("add", () => {
	test("destroys exactly the copies it counts, never past the need", async () => {
		const { owner, run, target } = await startedRun(NEEDED + 5);
		const res = await addCopies(owner, run.id, NEEDED, false);
		expect(res.added).toBe(NEEDED);
		expect(res.progress.added).toBe(NEEDED);
		expect(
			await InventoryItemModel.countDocuments({ itemId: target._id })
		).toBe(5);
		await expectCode(addCopies(owner, run.id, 1, false), "CHEMISTRY_OVERFILL");
	});

	test("concurrent adds conserve copies (destroyed = added)", async () => {
		const { owner, run, target } = await startedRun(30);
		const results = await settle(
			Array.from({ length: 6 }, () => addCopies(owner, run.id, 10, false))
		);
		const doc = await ChemistrySetProgressModel.findById(run.id).lean();
		const left = await InventoryItemModel.countDocuments({
			itemId: target._id,
		});
		expect(doc?.added).toBe(30);
		expect(left).toBe(0);
		expect(results.filter((r) => r.status === "fulfilled").length).toBe(3);
	});

	test("an add racing a market listing moves each copy once", async () => {
		const { owner, run, target } = await startedRun(1);
		const [row] = await InventoryItemModel.find({ itemId: target._id }).lean();
		const actor = { name: "P", steamId: owner.steamId, userId: owner.userId };
		await settle([
			addCopies(owner, run.id, 1, false),
			createListing(actor, String(row?._id), 500),
		]);
		const doc = await ChemistrySetProgressModel.findById(run.id).lean();
		const listed = await (
			await import("@hype/db")
		).MarketListingModel.countDocuments();
		expect((doc?.added ?? 0) + listed).toBe(1);
		expect(await InventoryItemModel.countDocuments()).toBe(0);
	});

	test("favourites and the equipped copy are only taken when picked", async () => {
		const { owner, run, target } = await startedRun(4);
		const rows = await InventoryItemModel.find({ itemId: target._id }).lean();
		await InventoryItemModel.updateOne(
			{ _id: rows[0]?._id },
			{ $set: { favourite: true } }
		);
		await LoadoutSlotModel.create({
			itemId: target._id,
			preset: 0,
			slot: 10,
			userId: owner.userId,
		});
		// 4 copies: 1 favourite, 3 plain, 1 of them kept for the equipped slot.
		const plain = await addCopies(owner, run.id, 10, false);
		expect(plain.added).toBe(2);
		expect(plain.progress.eligible).toBe(0);
		expect(plain.progress.protectedCopies).toBe(2);
		await expectCode(
			addCopies(owner, run.id, 1, false),
			"CHEMISTRY_NOT_ENOUGH_COPIES"
		);
		const picked = await addCopies(owner, run.id, 10, true);
		expect(picked.added).toBe(2);
		expect(await InventoryItemModel.countDocuments()).toBe(0);
		// The last copy went: the equipped slot is released.
		expect(await LoadoutSlotModel.countDocuments()).toBe(0);
	});

	test("the copy a slot wears stays, however old it is (#4089)", async () => {
		const { owner, run, target } = await startedRun(5);
		const rows = await InventoryItemModel.find({ itemId: target._id })
			.sort({ _id: 1 })
			.lean();
		const worn = rows.slice(0, 2).map((row) => row._id);
		for (const [preset, inventoryId] of worn.entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: setup
			await LoadoutSlotModel.create({
				inventoryId,
				itemId: target._id,
				preset,
				slot: 10,
				userId: owner.userId,
			});
		}
		const counts = await countEligible(owner, [target._id]);
		expect(counts.get(String(target._id))).toBe(3);
		const res = await addCopies(owner, run.id, 2, false);
		expect(res.progress.eligible).toBe(1);
		// With the box ticked the last spare copy still goes first.
		await addCopies(owner, run.id, 1, true);
		const left = await InventoryItemModel.find().sort({ _id: 1 }).lean();
		expect(left.map((row) => String(row._id))).toEqual(worn.map(String));
	});

	test("an Unusual copy is never counted or poured in (#1724)", async () => {
		const { owner, run, target } = await startedRun(3);
		const [first] = await InventoryItemModel.find({
			itemId: target._id,
		}).lean();
		await InventoryItemModel.updateOne(
			{ _id: first?._id },
			{ $set: { unusual: 13 } }
		);
		expect(await countCopies(owner, target._id)).toEqual({
			eligible: 2,
			protectedCopies: 0,
		});
		const counts = await countEligible(owner, [target._id]);
		expect(counts.get(String(target._id))).toBe(2);
		const res = await addCopies(owner, run.id, 10, true);
		expect(res.added).toBe(2);
		await expectCode(
			addCopies(owner, run.id, 1, true),
			"CHEMISTRY_NOT_ENOUGH_COPIES"
		);
		const left = await InventoryItemModel.find().lean();
		expect(left.map((row) => String(row._id))).toEqual([String(first?._id)]);
	});

	test("a page of items is counted as each item is alone", async () => {
		const owner = await makeOwner();
		const other = await makeOwner();
		const [plain, mixed, worn, none] = [
			await makeItem(),
			await makeItem(),
			await makeItem(),
			await makeItem(),
		];
		await giveCopies(owner, plain._id, 3);
		await giveCopies(owner, mixed._id, 3);
		await giveCopies(owner, worn._id, 1);
		await giveCopies(other, none._id, 2);
		const [favourite, stack] = await InventoryItemModel.find({
			itemId: mixed._id,
		}).lean();
		await InventoryItemModel.updateOne(
			{ _id: favourite?._id },
			{ $set: { favourite: true } }
		);
		await InventoryItemModel.updateOne(
			{ _id: stack?._id },
			{ $set: { quantity: 5 } }
		);
		for (const [slot, { _id }] of [plain, worn].entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: setup
			await LoadoutSlotModel.create({
				itemId: _id,
				preset: 0,
				slot: 10 + slot,
				userId: owner.userId,
			});
		}
		const ids = [plain, mixed, worn, none].map(({ _id }) => _id);
		const counts = await countEligible(owner, ids);
		expect(ids.map((id) => counts.get(String(id)) ?? 0)).toEqual([2, 1, 0, 0]);
		const alone = await Promise.all(ids.map((id) => countCopies(owner, id)));
		expect(alone.map(({ eligible }) => eligible)).toEqual([2, 1, 0, 0]);
	});

	test("only base copies count: a rarity variant of the target is never taken", async () => {
		const { owner, run, target } = await startedRun(0);
		const variant = await makeItem({
			name: target.name,
			parentId: target._id,
			price: 0,
			quality: "Holy",
		});
		await giveCopies(owner, variant._id, 3);
		await expectCode(
			addCopies(owner, run.id, 3, true),
			"CHEMISTRY_NOT_ENOUGH_COPIES"
		);
		expect(await InventoryItemModel.countDocuments()).toBe(3);
	});

	test("another player's run is not found; invalid counts are refused", async () => {
		const { run } = await startedRun(5);
		const other = await makeOwner();
		await expectCode(
			addCopies(other, run.id, 1, false),
			"CHEMISTRY_SET_NOT_FOUND"
		);
		const { owner, run: mine } = await startedRun(5);
		await expectCode(addCopies(owner, mine.id, 0, false), "INVALID_COUNT");
		await expectCode(
			addCopies(owner, mine.id, CHEMISTRY_RULES.maxAddPerRequest + 1, false),
			"INVALID_COUNT"
		);
	});
});

describe("complete", () => {
	test("needs a full set", async () => {
		const { owner, run } = await startedRun(3);
		await addCopies(owner, run.id, 3, false);
		await expectCode(completeSet(owner, run.id), "CHEMISTRY_NOT_FULL");
	});

	test("grants once, one variant definition, even when completions race", async () => {
		const { owner, run, target } = await startedRun(NEEDED);
		await addCopies(owner, run.id, NEEDED, false);
		const results = await settle([
			completeSet(owner, run.id),
			completeSet(owner, run.id),
			completeSet(owner, run.id),
		]);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		const variants = await StoreItemModel.find({
			parentId: target._id,
		}).lean();
		expect(variants).toHaveLength(1);
		expect(variants[0]?.quality).toBe("Holy");
		expect(variants[0]?.price).toBe(0);
		expect(variants[0]?.name).toBe(target.name);
		expect(
			await InventoryItemModel.countDocuments({ itemId: variants[0]?._id })
		).toBe(1);
		const overview = await getOverview(owner);
		expect(overview.active).toHaveLength(0);
		expect(overview.completed[0]?.item.quality).toBe("Holy");
	});

	test("the crafted item is the new copy, until it is another player's", async () => {
		const { owner, run } = await startedRun(NEEDED);
		await addCopies(owner, run.id, NEEDED, false);
		const { craft, inventoryId } = await completeSet(owner, run.id);
		const row = await InventoryItemModel.findById(inventoryId).lean();
		expect(craft.item.serial).toBe(row?.serial);
		const shelfItem = async () => (await getOverview(owner)).completed[0]?.item;
		expect((await shelfItem())?.serial).toBe(row?.serial);

		const other = await makeOwner();
		await InventoryItemModel.updateOne(
			{ _id: inventoryId },
			{ $set: { userId: other.userId } }
		);
		expect((await shelfItem())?.quality).toBe("Holy");
		expect(await shelfItem()).not.toHaveProperty("serial");
	});

	test("two players crafting the same item share one variant definition", async () => {
		const target = await makeItem();
		const runs: {
			owner: Awaited<ReturnType<typeof makeOwner>>;
			run: { id: string };
		}[] = [];
		for (let i = 0; i < 2; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: setup
			const owner = await makeOwner();
			const run = await startSet(owner, await giveSet(owner, target));
			await giveCopies(owner, target._id, NEEDED);
			await addCopies(owner, run.id, NEEDED, false);
			runs.push({ owner, run });
		}
		await settle(runs.map(({ owner, run }) => completeSet(owner, run.id)));
		expect(await StoreItemModel.countDocuments({ parentId: target._id })).toBe(
			1
		);
		expect(
			await InventoryItemModel.countDocuments({ itemId: { $ne: target._id } })
		).toBe(2);
	});
});

describe("the hold of what went in (#483)", () => {
	const later = new Date(Date.now() + 7_200_000);

	/** Holds one copy of `item` until `heldUntil`. */
	const hold = (item: { _id: unknown }, heldUntil: Date) =>
		InventoryItemModel.updateOne(
			{ itemId: String(item._id) },
			{ $set: { heldUntil } }
		);

	/** Fills and completes the run; the hold of the crafted copy. */
	async function craftedHold(owner: Owner, id: string) {
		await addCopies(owner, id, NEEDED, false);
		const { inventoryId } = await completeSet(owner, id);
		const row = await InventoryItemModel.findById(inventoryId).lean();
		return row?.heldUntil ?? null;
	}

	test("one held copy: the crafted copy has its hold", async () => {
		const { owner, run, target } = await startedRun(NEEDED);
		await hold(target, later);
		expect(await craftedHold(owner, run.id)).toEqual(later);
	});

	test("a held set: the crafted copy has its hold", async () => {
		const owner = await makeOwner();
		const target = await makeItem();
		const setRow = await giveSet(owner, target);
		await InventoryItemModel.updateOne(
			{ _id: setRow },
			{ $set: { heldUntil: later } }
		);
		const run = await startSet(owner, setRow);
		await giveCopies(owner, target._id, NEEDED);
		await hold(target, new Date(later.getTime() - 3_600_000));
		expect(await craftedHold(owner, run.id)).toEqual(later);
	});

	test("one copy of a repeat set crate: the crafted copy has its shop rule (#2038)", async () => {
		const { owner, run, target } = await startedRun(NEEDED);
		await InventoryItemModel.updateOne(
			{ itemId: String(target._id) },
			{ $set: { noResale: true, paidPrice: 0 } }
		);
		await addCopies(owner, run.id, NEEDED, false);
		const { inventoryId } = await completeSet(owner, run.id);
		expect(await InventoryItemModel.findById(inventoryId).lean()).toMatchObject(
			{ noResale: true, paidPrice: 0 }
		);
	});

	test("nothing held: no hold", async () => {
		const { owner, run } = await startedRun(NEEDED);
		expect(await craftedHold(owner, run.id)).toBeNull();
	});
});

describe("abandon", () => {
	test("progress and the set are lost; the run cannot be used again", async () => {
		const { owner, run, target } = await startedRun(10);
		await addCopies(owner, run.id, 10, false);
		await abandonSet(owner, run.id);
		expect(await InventoryItemModel.countDocuments()).toBe(0);
		await expectCode(addCopies(owner, run.id, 1, false), "CHEMISTRY_SET_ENDED");
		await expectCode(completeSet(owner, run.id), "CHEMISTRY_SET_ENDED");
		await expectCode(abandonSet(owner, run.id), "CHEMISTRY_SET_ENDED");
		// A new set for the same target can start.
		await startSet(owner, await giveSet(owner, target));
	});

	test("another player cannot abandon your run", async () => {
		const { run } = await startedRun();
		await expectCode(
			abandonSet(await makeOwner(), run.id),
			"CHEMISTRY_SET_NOT_FOUND"
		);
	});
});

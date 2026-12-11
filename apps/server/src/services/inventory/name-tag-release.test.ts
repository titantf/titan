// The one-off release steps of the name tag slot after the name
// (scripts/name-tags-release.ts): starred tags move to slot 60, and stored
// workshop Name Dyes become "red,blu" exactly once.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/inventory/name-tag-release.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { NAME_TAG_SLOT } from "@hype/contracts/name-tags";
import {
	InventoryItemModel,
	LoadoutSlotModel,
	mongoose,
	StoreItemModel,
	WorkshopSubmissionModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
	SERVER_TEST_SCOPE,
	testDatabaseName,
} from "../../testing/db";
import {
	fixWorkshopNameDyeOrder,
	moveStarredTagsToBackSlot,
	swapDyeOrder,
	WORKSHOP_DYE_MIGRATION_ID,
} from "./name-tag-release";

/** The two rows a test just made, typed as present. */
function two<T>(rows: T[]): [T, T] {
	const [a, b] = rows;
	if (!(a && b)) {
		throw new Error("expected two rows");
	}
	return [a, b];
}

const { back: BACK, front: FRONT } = NAME_TAG_SLOT;
const markers = () => mongoose.connection.collection("data_migrations");

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	if (mongoose.connection.name !== testDatabaseName(SERVER_TEST_SCOPE)) {
		throw new Error(`Refusing to run against ${mongoose.connection.name}`);
	}
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		StoreItemModel.deleteMany({}),
		InventoryItemModel.deleteMany({}),
		LoadoutSlotModel.deleteMany({}),
		WorkshopSubmissionModel.deleteMany({}),
		markers().deleteMany({}),
	]);
});

/** A player wearing `itemId` in `slot` of `preset`, with one copy remembering the slot. */
async function wearing(
	itemId: mongoose.Types.ObjectId,
	slot: number,
	preset = 0,
	userId = new mongoose.Types.ObjectId()
) {
	await InventoryItemModel.create({ itemId, loadoutSlot: slot, userId });
	await LoadoutSlotModel.create({ itemId, preset, slot, userId });
	return userId;
}

describe("starred tags move to the slot after the name", () => {
	test("moves a starred tag from slot 3 to slot 60, with its copy's slot", async () => {
		const [starred, plain] = two(
			await StoreItemModel.create([
				{ name: "Name Tag: *of Dustbowl", type: "Name Tag" },
				{ name: "Name Tag: Sir", type: "Name Tag" },
			])
		);
		const a = await wearing(starred._id, FRONT);
		const b = await wearing(plain._id, FRONT);

		expect(await moveStarredTagsToBackSlot({ dryRun: true })).toEqual({
			found: 1,
			moved: 1,
			skipped: 0,
		});
		expect(await LoadoutSlotModel.countDocuments({ slot: BACK })).toBe(0);

		expect(await moveStarredTagsToBackSlot()).toEqual({
			found: 1,
			moved: 1,
			skipped: 0,
		});
		expect((await LoadoutSlotModel.findOne({ userId: a }).lean())?.slot).toBe(
			BACK
		);
		expect(
			(await InventoryItemModel.findOne({ userId: a }).lean())?.loadoutSlot
		).toBe(BACK);
		expect((await LoadoutSlotModel.findOne({ userId: b }).lean())?.slot).toBe(
			FRONT
		);
		// Safe to run again: nothing starred is left in slot 3.
		expect(await moveStarredTagsToBackSlot()).toEqual({
			found: 0,
			moved: 0,
			skipped: 0,
		});
	});

	test("leaves the tag where it is when slot 60 of that preset is taken", async () => {
		const [starred, other] = two(
			await StoreItemModel.create([
				{ name: "Limited Name Tag: *the Brave", type: "Limited Name Tag" },
				{ name: "Name Tag: Jr.", type: "Name Tag" },
			])
		);
		const user = await wearing(starred._id, FRONT);
		await LoadoutSlotModel.create({
			itemId: other._id,
			preset: 0,
			slot: BACK,
			userId: user,
		});
		// Another preset of the same player is free: that one moves.
		await LoadoutSlotModel.create({
			itemId: starred._id,
			preset: 4,
			slot: FRONT,
			userId: user,
		});
		expect(await moveStarredTagsToBackSlot()).toEqual({
			found: 2,
			moved: 1,
			skipped: 1,
		});
		const rows = await LoadoutSlotModel.find({ userId: user })
			.sort({ preset: 1, slot: 1 })
			.lean();
		expect(rows.map((r) => [r.preset, r.slot, String(r.itemId)])).toEqual([
			[0, FRONT, String(starred._id)],
			[0, BACK, String(other._id)],
			[4, BACK, String(starred._id)],
		]);
	});

	test("ignores starred items that are not name tags", async () => {
		const trail = await StoreItemModel.create({
			name: "*Sparkle",
			type: "Trail",
		});
		await wearing(trail._id, FRONT);
		expect((await moveStarredTagsToBackSlot()).found).toBe(0);
	});
});

describe("workshop Name Dyes become red first", () => {
	const submission = (itemType: string, itemFunction: string) => ({
		itemFunction,
		itemType,
		title: `${itemType} ${itemFunction}`,
		userId: new mongoose.Types.ObjectId(),
	});

	test("swaps two colours, nothing else", () => {
		expect(swapDyeOrder("0000ff,ff0000")).toBe("ff0000,0000ff");
		expect(swapDyeOrder("ff0000")).toBe("ff0000");
		expect(swapDyeOrder("a,b,c")).toBe("a,b,c");
	});

	test("swaps stored dyes once, keeps other types, and a re-run is a no-op", async () => {
		const [dye, tag] = two(
			await WorkshopSubmissionModel.create([
				submission("Name Dye", "0000ff,ff0000"),
				submission("Name Tag", "e7b53b"),
			])
		);
		const before = (await WorkshopSubmissionModel.findById(dye._id).lean())
			?.updatedAt;

		expect(await fixWorkshopNameDyeOrder({ dryRun: true })).toEqual({
			changed: 1,
		});
		expect(await markers().countDocuments()).toBe(0);

		expect(await fixWorkshopNameDyeOrder()).toEqual({ changed: 1 });
		const after = await WorkshopSubmissionModel.findById(dye._id).lean();
		expect(after?.itemFunction).toBe("ff0000,0000ff");
		// Not an edit by the author: `updatedAt` stays.
		expect(after?.updatedAt?.getTime()).toBe(before?.getTime());
		expect(
			(await WorkshopSubmissionModel.findById(tag._id).lean())?.itemFunction
		).toBe("e7b53b");
		expect(
			await markers().findOne({ _id: WORKSHOP_DYE_MIGRATION_ID } as never)
		).toMatchObject({ changed: 1 });

		// A second run would swap them back: the marker stops it.
		expect(await fixWorkshopNameDyeOrder()).toBeNull();
		expect(
			(await WorkshopSubmissionModel.findById(dye._id).lean())?.itemFunction
		).toBe("ff0000,0000ff");
	});
});

// The creator's own copy of an accepted Workshop item (#473): one per
// submission from every way of accepting it, none for a reupload, and the
// check of items accepted before.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import type { StaffItemDraft } from "@hype/contracts/staff-items";

import {
	type Cast,
	call,
	db,
	giveCopies,
	ITEMS,
	seedItem,
	setUpCast,
	tearDown,
} from "../../testing/staff-items-harness";

// After the harness has set the test environment.
const { listAcceptedWorkshopItems } = await import(
	"../../services/inventory/staff-items/workshop-backfill"
);
const { checkCreatorCopies } = await import(
	"../../services/inventory/staff-items/workshop-creator-copy"
);
const { grantItems } = await import("../../services/inventory/items");

let cast: Cast;
let seq = 0;

/** A workshop item submission by the player, straight to the database. */
async function submission(
	fields: Record<string, unknown> = {}
): Promise<string> {
	seq += 1;
	const doc = await db.WorkshopSubmissionModel.create({
		author: true,
		itemFunction: "E7B53B",
		itemName: `Name Tag: Numbat ${seq}`,
		itemPrice: 42_000,
		itemRarity: "Rare",
		itemType: "Name Tag",
		result: "pending",
		steamId: cast.member.steamId,
		title: `Numbat Tag ${seq}`,
		type: "Item",
		userId: cast.member.id,
		...fields,
	});
	return String(doc._id);
}

/** An item accepted before creators got a copy: linked, no copy given. */
async function oldAccepted(
	fields: Record<string, unknown> = {}
): Promise<{ id: string; itemId: string }> {
	const id = await submission({ result: "accepted", ...fields });
	const itemId = await seedItem({ name: `Old Numbat ${seq}` });
	await db.StoreItemChangeModel.collection.insertOne({
		action: "create",
		actorId: new db.mongoose.Types.ObjectId(cast.root.id),
		createdAt: new Date(),
		itemId: new db.mongoose.Types.ObjectId(itemId),
		submissionId: new db.mongoose.Types.ObjectId(id),
	});
	return { id, itemId };
}

const accept = (id: string) =>
	call("POST", `/api/workshop/submissions/${id}/accept`, {
		body: {},
		user: cast.mod,
	});

const copies = () =>
	db.InventoryItemModel.find({ userId: cast.member.id }).lean();

const notices = () =>
	db.NotificationModel.countDocuments({
		recipientId: cast.member.id,
		type: "workshop.creator_copy",
	});

beforeAll(async () => {
	cast = await setUpCast();
	await db.WorkshopSubmissionModel.init();
}, 120_000);

beforeEach(async () => {
	await Promise.all([
		db.WorkshopSubmissionModel.deleteMany({}),
		db.InventoryItemModel.deleteMany({}),
		db.NotificationModel.deleteMany({}),
	]);
});

afterAll(tearDown);

describe("an accept gives the creator a copy", () => {
	test("one copy and one notice, also when it is accepted again", async () => {
		const id = await submission();
		const res = await accept(id);
		expect(res.status).toBe(200);
		const { itemId } = (await res.json()) as { itemId: string };
		const [copy, ...more] = await copies();
		expect(more).toEqual([]);
		expect(String(copy?.itemId)).toBe(itemId);
		const history = await db.ItemHistoryModel.findOne({
			event: "created",
			itemId,
		}).lean();
		expect(history).toMatchObject({
			origin: "reward",
			refId: id,
			refType: "WorkshopSubmission",
		});

		expect((await accept(id)).status).toBe(200);
		expect(await copies()).toHaveLength(1);
		expect(await notices()).toBe(1);
		const doc = await db.WorkshopSubmissionModel.findById(id).lean();
		expect(doc?.creatorCopyAt).toBeInstanceOf(Date);
	});

	test("the Item Editor's save and accept, and the listing job, give it too", async () => {
		const edited = await submission();
		const draft = (await (
			await call("POST", `${ITEMS}/from-submission/${edited}`, {
				user: cast.root,
			})
		).json()) as StaffItemDraft;
		const made = await call("POST", ITEMS, {
			body: {
				...draft.values,
				acceptSubmission: true,
				reason: "made in the editor",
				submissionId: edited,
			},
			user: cast.root,
		});
		expect(made.status).toBe(201);
		expect(await copies()).toHaveLength(1);

		await submission({ result: "accepted" });
		expect(await listAcceptedWorkshopItems()).toMatchObject({ listed: 1 });
		expect(await copies()).toHaveLength(2);
	});

	test("a reupload and a submission that is no item give nothing", async () => {
		expect((await accept(await submission({ author: false }))).status).toBe(
			200
		);
		expect((await accept(await submission({ type: "Map" }))).status).toBe(200);
		expect(await copies()).toHaveLength(0);
		expect(await notices()).toBe(0);
	});
});

describe("the check of items accepted before", () => {
	test("counts without giving, then gives only what is missing, once", async () => {
		const missing = await oldAccepted();
		const bought = await oldAccepted();
		const byStaff = await oldAccepted();
		const unclear = await oldAccepted();
		await oldAccepted({ author: false });
		await submission({ itemType: "Hat", result: "accepted" });
		await oldAccepted({
			steamId: "",
			userId: new db.mongoose.Types.ObjectId(),
		});
		const owner = {
			steamId: cast.member.steamId,
			userId: new db.mongoose.Types.ObjectId(cast.member.id),
		};
		await grantItems(owner, bought.itemId, 1, undefined, {
			cause: { origin: "shop" },
		});
		await grantItems(owner, byStaff.itemId, 1, undefined, {
			cause: { actorId: cast.root.id, origin: "staff" },
		});
		// A row from before the item history: no serial.
		await giveCopies(cast.member, unclear.itemId);

		const dry = await checkCreatorCopies({ apply: false });
		expect(dry).toEqual({
			accepted: 7,
			failed: [],
			given: 1,
			givenNow: 0,
			missing: [missing.id, bought.id],
			noAccount: 1,
			noItem: 1,
			notCreator: 1,
			unclear: [unclear.id],
		});
		expect(await copies()).toHaveLength(3);

		const run = await checkCreatorCopies({ apply: true });
		expect(run).toMatchObject({ failed: [], givenNow: 2 });
		expect(await copies()).toHaveLength(5);
		expect(await notices()).toBe(2);

		const again = await checkCreatorCopies({ apply: true });
		expect(again).toMatchObject({ given: 3, givenNow: 0, missing: [] });
		expect(await copies()).toHaveLength(5);
	});
});

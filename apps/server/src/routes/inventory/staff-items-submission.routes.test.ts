// From a workshop submission to a store item: the picker, the prefilled
// draft (nothing saved), the link on the history row, and the values staff set
// for one they vote on: the vote makes the item exactly once, or not at all.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import { TITLE_ITEM_TYPE } from "@hype/contracts/player-titles";
import type {
	StaffItemDraft,
	StaffSubmissionPick,
} from "@hype/contracts/staff-items";

import {
	type Cast,
	call,
	changesFor,
	createItem,
	db,
	errorCode,
	ITEMS,
	savedOf,
	seedItem,
	setUpCast,
	staffLogFor,
	tearDown,
} from "../../testing/staff-items-harness";
import { settleByVote } from "../../testing/staff-vote";

let cast: Cast;
let seq = 0;

/** A workshop item submission by the player, written straight to the database. */
async function submission(
	fields: Record<string, unknown> = {}
): Promise<string> {
	seq += 1;
	const doc = await db.WorkshopSubmissionModel.create({
		itemDescription: "Glows in the dark.",
		itemFunction: "E7B53B",
		itemImage: "https://img.example/tag.png",
		itemName: `Name Tag: Workshop ${seq}`,
		itemPrice: 450,
		itemRarity: "Rare",
		itemType: "Name Tag",
		result: "pending",
		steamId: cast.member.steamId,
		title: `Workshop Tag ${seq}`,
		type: "Item",
		userId: cast.member.id,
		...fields,
	});
	return String(doc._id);
}

const draftOf = (id: string) =>
	call("POST", `${ITEMS}/from-submission/${id}`, { user: cast.root });

const resultOf = async (id: string) =>
	(await db.WorkshopSubmissionModel.findById(id).lean())?.result;

const acceptedNotices = (id: string) =>
	db.NotificationModel.countDocuments({
		"payload.workshopId": id,
		type: "workshop.accepted",
	});

const itemsNamed = (name: string) => db.StoreItemModel.countDocuments({ name });

/** The body the editor sends after a draft: its values plus what staff add. */
function bodyFrom(draft: StaffItemDraft, extra: Record<string, unknown> = {}) {
	return {
		...draft.values,
		reason: "accepted workshop item",
		submissionId: draft.submission.id,
		...extra,
	};
}

beforeAll(async () => {
	cast = await setUpCast();
}, 120_000);

afterAll(tearDown);

describe("GET /items/submissions", () => {
	test("pending and accepted item submissions, newest first, searched by title", async () => {
		const pending = await submission({ title: "Picker Pending" });
		const accepted = await submission({
			result: "accepted",
			title: "Picker Accepted",
		});
		await submission({ result: "closed_mod", title: "Picker Closed" });
		await submission({ deleted: true, title: "Picker Deleted" });
		await submission({ title: "Picker Map", type: "Map" });
		const res = await call("GET", `${ITEMS}/submissions?q=picker`, {
			user: cast.root,
		});
		expect(res.status).toBe(200);
		const { items } = (await res.json()) as { items: StaffSubmissionPick[] };
		expect(items.map((item) => item.id).sort()).toEqual(
			[pending, accepted].sort()
		);
		expect(items.find((item) => item.id === pending)).toMatchObject({
			author: cast.member.name,
			itemRarity: "Rare",
			itemType: "Name Tag",
			result: "pending",
			title: "Picker Pending",
			usedByItemId: null,
		});
	});
});

describe("POST /items/from-submission/:submissionId", () => {
	test("a prefilled draft; nothing is saved", async () => {
		const id = await submission({ title: "Draft Tag" });
		const before = await db.StoreItemModel.countDocuments({});
		const res = await draftOf(id);
		expect(res.status).toBe(200);
		const draft = (await res.json()) as StaffItemDraft;
		expect(draft.values).toMatchObject({
			description: "Glows in the dark.",
			function: "E7B53B",
			image: "images/items/name_tag.png",
			isGiftable: true,
			isMarketable: true,
			isTradable: true,
			loadoutSlot: 3,
			price: 450,
			quality: "Rare",
			sale: 0,
			type: "Name Tag",
		});
		expect(draft.values.name).toStartWith("Name Tag: Workshop");
		expect(draft.submission).toMatchObject({
			author: cast.member.name,
			id,
			result: "pending",
			title: "Draft Tag",
			usedByItemId: null,
		});
		expect(await db.StoreItemModel.countDocuments({})).toBe(before);
		expect(await resultOf(id)).toBe("pending");
	});

	test("a name dye keeps the designer's RED first order; a title keeps its gradient", async () => {
		const id = await submission({
			itemFunction: "ff0000,0000ff",
			itemName: "Name Dye: Workshop Sky",
			itemType: "Name Dye",
		});
		const draft = (await (await draftOf(id)).json()) as StaffItemDraft;
		expect(draft.values).toMatchObject({
			function: "FF0000,0000FF",
			loadoutSlot: 4,
			type: "Name Dye",
		});
		const title = await submission({
			itemFunction: "sweep 7 9EFFEF D1FFD6",
			itemName: "Title: Workshop Sky",
			itemType: TITLE_ITEM_TYPE,
		});
		const titled = (await (await draftOf(title)).json()) as StaffItemDraft;
		expect(titled.values.function).toBe("sweep 7 9EFFEF D1FFD6");
	});

	test("unreadable values fall back to safe defaults, with notes", async () => {
		const id = await submission({
			itemFunction: "not-a-colour",
			itemRarity: "Shiny",
			itemType: "Hovercraft",
		});
		const draft = (await (await draftOf(id)).json()) as StaffItemDraft;
		expect(draft.values).toMatchObject({
			function: "",
			quality: "Common",
			type: "Miscellaneous",
		});
		expect(draft.notes.length).toBeGreaterThanOrEqual(2);
	});

	test("closed, deleted, non-item and unknown submissions are refused", async () => {
		const closed = await submission({ result: "closed" });
		const deleted = await submission({ deleted: true });
		const map = await submission({ type: "Map" });
		const missing = String(new db.mongoose.Types.ObjectId());
		expect(await errorCode(await draftOf(closed))).toBe("SUBMISSION_CLOSED");
		expect(await errorCode(await draftOf(deleted))).toBe(
			"SUBMISSION_NOT_FOUND"
		);
		expect(await errorCode(await draftOf(map))).toBe("SUBMISSION_NOT_AN_ITEM");
		expect(await errorCode(await draftOf(missing))).toBe(
			"SUBMISSION_NOT_FOUND"
		);
	});
});

const draftFor = async (id: string) =>
	(await (await draftOf(id)).json()) as StaffItemDraft;

describe("POST /items with a submission", () => {
	test("an accepted one is linked on the history row, once, without a second notice", async () => {
		const id = await submission({ result: "accepted", title: "Was Accepted" });
		const draft = await draftFor(id);
		const key = randomUUID();
		const res = await createItem(cast.root, bodyFrom(draft), key);
		expect(res.status).toBe(201);
		const saved = await savedOf(res);
		expect(saved.submission).toEqual({ id });
		const [row] = await changesFor(saved.item.id);
		expect(row?.action).toBe("create");
		expect(String(row?.submissionId)).toBe(id);
		expect((await staffLogFor(saved.item.id))[0]).toContain(
			`from workshop submission ${id}`
		);
		// The picker now shows which item was made from it.
		const picked = await draftFor(id);
		expect(picked.submission.usedByItemId).toBe(saved.item.id);
		// The same request again (a retry): the stored answer, nothing new.
		const retry = await createItem(cast.root, bodyFrom(draft), key);
		expect((await savedOf(retry)).item.id).toBe(saved.item.id);
		const second = await createItem(cast.root, bodyFrom(draft));
		expect(second.status).toBe(409);
		expect(await errorCode(second)).toBe("SUBMISSION_ALREADY_USED");
		expect(await itemsNamed(draft.values.name)).toBe(1);
		expect(await acceptedNotices(id)).toBe(0);
	});

	test("one that staff vote on, one they closed and an unknown one make no item", async () => {
		const id = await submission({ title: "Not Decided" });
		const draft = await draftFor(id);
		const make = async (submissionId = id) =>
			await errorCode(
				await createItem(cast.root, bodyFrom(draft, { submissionId }))
			);
		expect(await make()).toBe("SUBMISSION_IN_REVIEW");
		await db.WorkshopSubmissionModel.updateOne(
			{ _id: id },
			{ $set: { result: "closed_mod" } }
		);
		expect(await make()).toBe("SUBMISSION_CLOSED");
		expect(await make(String(new db.mongoose.Types.ObjectId()))).toBe(
			"SUBMISSION_NOT_FOUND"
		);
		expect(await itemsNamed(draft.values.name)).toBe(0);
		expect(
			await db.StoreItemChangeModel.countDocuments({ submissionId: id })
		).toBe(0);
	});
});

describe("PUT /items/from-submission/:submissionId", () => {
	const setValues = async (
		id: string,
		extra: Record<string, unknown> = {},
		user = cast.root
	) =>
		await call("PUT", `${ITEMS}/from-submission/${id}`, {
			body: {
				...(await draftFor(id)).values,
				reason: "a fair price",
				...extra,
			},
			user,
		});

	test("the vote makes the item with the values staff set, once", async () => {
		const id = await submission({ title: "With Other Values" });
		const { name } = (await draftFor(id)).values;
		expect((await setValues(id, { price: 700 })).status).toBe(200);
		expect(await itemsNamed(name)).toBe(0);
		expect(await resultOf(id)).toBe("pending");

		const { itemId } = await settleByVote(id);
		const item = await db.StoreItemModel.findById(itemId).lean();
		expect(item).toMatchObject({ name, price: 700 });
		expect(await itemsNamed(name)).toBe(1);
		expect(await resultOf(id)).toBe("accepted");
		expect(await acceptedNotices(id)).toBe(1);
		await expect(settleByVote(id)).rejects.toThrow("No open staff vote");
	});

	test("values staff set do not put a Supply Store item in the Shop", async () => {
		const id = await submission({ title: "Supply Only" });
		await db.WorkshopPlacementModel.create({
			currency: "credits",
			destination: "supply",
			price: 450,
			submissionId: id,
		});
		const set = await setValues(id, { description: "Glows a little." });
		expect(set.status).toBe(200);
		const { itemId } = await settleByVote(id);
		expect(await db.StoreItemModel.findById(itemId).lean()).toMatchObject({
			description: "Glows a little.",
			price: 0,
			quality: "Rare",
		});
		const offers = await db.SupplyOfferModel.find({
			"items.itemId": itemId,
		}).lean();
		expect(offers.map(({ price }) => price)).toEqual([450]);
	});

	test("an item for a chest keeps the chest's rarity, at the price staff set", async () => {
		const chest = await seedItem({
			function: "Chest",
			name: "Chest",
			quality: "Epic",
			type: "Chest",
		});
		const id = await submission({ title: "Chest Drop" });
		await db.WorkshopPlacementModel.create({
			currency: "credits",
			destination: `chest:${chest}`,
			price: 450,
			submissionId: id,
		});
		expect((await setValues(id, { price: 700 })).status).toBe(200);
		const { itemId } = await settleByVote(id);
		expect(await db.StoreItemModel.findById(itemId).lean()).toMatchObject({
			price: 700,
			quality: "Epic",
		});
	});

	test("bad values and a submission that is closed are refused", async () => {
		const id = await submission({ title: "Bad Values" });
		const bad = await setValues(id, { function: "Item_MadeUp" });
		expect(bad.status).toBe(400);
		expect(await resultOf(id)).toBe("pending");
		const { values } = await draftFor(id);
		await db.WorkshopSubmissionModel.updateOne(
			{ _id: id },
			{ $set: { result: "closed_mod" } }
		);
		const closed = await call("PUT", `${ITEMS}/from-submission/${id}`, {
			body: { ...values, reason: "a fair price" },
			user: cast.root,
		});
		expect(closed.status).toBe(409);
		expect(await acceptedNotices(id)).toBe(0);
	});

	test("nobody sets the values of what they made", async () => {
		const id = await submission({
			steamId: cast.root.steamId,
			title: "Made By Root",
			userId: cast.root.id,
		});
		const own = await setValues(id);
		expect(own.status).toBe(403);
		expect(await errorCode(own)).toBe("OWN_SUBMISSION");
	});
});

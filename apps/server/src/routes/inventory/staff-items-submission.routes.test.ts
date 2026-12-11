// From a workshop submission to a store item: the picker, the prefilled
// draft (nothing saved), the link on the history row, and "Save item and
// accept the submission" as one step: both happen exactly once, or neither.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import type {
	StaffItemDraft,
	StaffSubmissionPick,
} from "@hype/contracts/staff-items";
import type { Cast } from "../../testing/staff-items-harness";
import {
	call,
	changesFor,
	createItem,
	db,
	errorCode,
	ITEMS,
	savedOf,
	setUpCast,
	staffLogFor,
	tearDown,
} from "../../testing/staff-items-harness";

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
			image: "https://img.example/tag.png",
			isTradable: false,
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

	test("a name dye: the workshop's BLU,RED becomes the game's RED,BLU, with a note", async () => {
		const id = await submission({
			itemFunction: "0000ff,ff0000",
			itemName: "Name Dye: Workshop Sky",
			itemType: "Name Dye",
		});
		const draft = (await (await draftOf(id)).json()) as StaffItemDraft;
		expect(draft.values).toMatchObject({
			function: "FF0000,0000FF",
			loadoutSlot: 4,
			type: "Name Dye",
		});
		expect(draft.notes.join(" ")).toContain("RED first");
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

describe("POST /items with a submission", () => {
	const draftFor = async (id: string) =>
		(await (await draftOf(id)).json()) as StaffItemDraft;

	test("saving records the submission on the history row; a pending one stays pending unless asked", async () => {
		const id = await submission({ title: "Linked Only" });
		const draft = await draftFor(id);
		const res = await createItem(cast.root, bodyFrom(draft));
		expect(res.status).toBe(201);
		const saved = await savedOf(res);
		expect(saved.submission).toEqual({ accepted: false, id });
		expect(await resultOf(id)).toBe("pending");
		const [row] = await changesFor(saved.item.id);
		expect(row?.action).toBe("create");
		expect(String(row?.submissionId)).toBe(id);
		expect((await staffLogFor(saved.item.id))[0]).toContain(
			`from workshop submission ${id}`
		);
		// The picker now shows which item was made from it.
		const picked = await draftFor(id);
		expect(picked.submission.usedByItemId).toBe(saved.item.id);
	});

	test("save and accept: the item and the acceptance, once, however often it is sent", async () => {
		const id = await submission({ title: "Save And Accept" });
		const draft = await draftFor(id);
		const body = bodyFrom(draft, { acceptSubmission: true });
		const key = randomUUID();
		const first = await createItem(cast.root, body, key);
		expect(first.status).toBe(201);
		const saved = await savedOf(first);
		expect(saved.submission).toEqual({ accepted: true, id });
		expect(await resultOf(id)).toBe("accepted");
		expect(await acceptedNotices(id)).toBe(1);
		expect(await itemsNamed(draft.values.name)).toBe(1);
		// The same request again (a retry): the stored answer, nothing new.
		const retry = await createItem(cast.root, body, key);
		expect((await savedOf(retry)).item.id).toBe(saved.item.id);
		// A second, new request for the same submission is refused.
		const second = await createItem(cast.root, body);
		expect(second.status).toBe(409);
		expect(await errorCode(second)).toBe("SUBMISSION_ALREADY_USED");
		expect(await itemsNamed(draft.values.name)).toBe(1);
		expect(await acceptedNotices(id)).toBe(1);
	});

	test("an already accepted submission is linked without a second notification", async () => {
		const id = await submission({ result: "accepted", title: "Was Accepted" });
		const res = await createItem(
			cast.root,
			bodyFrom(await draftFor(id), { acceptSubmission: true })
		);
		expect(res.status).toBe(201);
		expect((await savedOf(res)).submission).toEqual({ accepted: true, id });
		expect(await acceptedNotices(id)).toBe(0);
	});

	test("both or neither: when the submission cannot be accepted, no item is made", async () => {
		const id = await submission({ title: "Closed Meanwhile" });
		const draft = await draftFor(id);
		// Closed by a moderator after the editor was opened.
		await db.WorkshopSubmissionModel.updateOne(
			{ _id: id },
			{ $set: { result: "closed_mod" } }
		);
		const res = await createItem(
			cast.root,
			bodyFrom(draft, { acceptSubmission: true })
		);
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("SUBMISSION_CLOSED");
		expect(await itemsNamed(draft.values.name)).toBe(0);
		expect(
			await db.StoreItemChangeModel.countDocuments({ submissionId: id })
		).toBe(0);
		expect(await acceptedNotices(id)).toBe(0);
		expect(await resultOf(id)).toBe("closed_mod");
	});

	test("and when the item is refused, the submission is not accepted", async () => {
		const id = await submission({ title: "Bad Item" });
		const draft = await draftFor(id);
		const res = await createItem(
			cast.root,
			bodyFrom(draft, { acceptSubmission: true, function: "Item_MadeUp" })
		);
		expect(res.status).toBe(400);
		expect(await resultOf(id)).toBe("pending");
		expect(await acceptedNotices(id)).toBe(0);
		const missing = String(new db.mongoose.Types.ObjectId());
		const unknown = await createItem(
			cast.root,
			bodyFrom(draft, { submissionId: missing })
		);
		expect(await errorCode(unknown)).toBe("SUBMISSION_NOT_FOUND");
		expect(await itemsNamed(draft.values.name)).toBe(0);
	});
});

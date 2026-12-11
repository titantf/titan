// HTTP tests of designed submissions without a sound: the Name Dye order the
// game reads, the name tag round trip, and what an edit may change. The
// eight text kinds are in ./designer-text.routes.test.ts.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { clearTestDatabase } from "../../testing/db";
import type { TestUser } from "../../testing/workshop-designer";
import {
	call,
	db,
	designed,
	detailOf,
	formEdit,
	makeUser,
	submitDesign,
} from "../../testing/workshop-designer";

const { mongoose, WorkshopDesignModel, WorkshopSubmissionModel } = db;

let author: TestUser;

beforeAll(async () => {
	await mongoose.connection.asPromise();
	author = await makeUser();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

const submit = (body: Record<string, unknown>) => submitDesign(author, body);

describe("Name Dye", () => {
	test("the function is red,blu: the order the game reads", async () => {
		const created = await submit(
			designed({ dyeBlu: "#5885A2", dyeRed: "B8383B", kind: "name-dye" })
		);
		expect(created.status).toBe(201);
		const detail = await detailOf(created.body.id);
		expect(detail.submission).toMatchObject({
			itemFunction: "b8383b,5885a2",
			itemType: "Name Dye",
		});
		expect(detail.design).toMatchObject({
			dyeBlu: "5885a2",
			dyeRed: "b8383b",
			kind: "name-dye",
		});
	});

	test("the old colour fields write the same order", async () => {
		const created = await submit({
			itemName: "Old form dye",
			itemType: "Name Dye",
			namedyeBlu: "0000ff",
			namedyeRed: "ff0000",
			title: "From an old client",
			type: "Item",
		});
		expect(created.status).toBe(201);
		const detail = await detailOf(created.body.id);
		expect(detail.submission.itemFunction).toBe("ff0000,0000ff");
		expect(detail.design).toMatchObject({ dyeBlu: "0000ff", dyeRed: "ff0000" });
	});

	test("a dye stored before the fix (blu,red) still shows the right teams", async () => {
		const doc = await WorkshopSubmissionModel.create({
			itemFunction: "0000ff,ff0000",
			itemName: "Legacy dye",
			itemType: "Name Dye",
			title: "Imported",
			type: "Item",
			userId: author.id,
		});
		const detail = await detailOf(String(doc._id));
		expect(detail.design).toMatchObject({ dyeBlu: "0000ff", dyeRed: "ff0000" });
	});

	test("both colours are required", async () => {
		const res = await submit(designed({ dyeRed: "ff0000", kind: "name-dye" }));
		expect([res.status, res.code]).toEqual([422, "DESIGN_COLOR_REQUIRED"]);
	});
});

describe("Name Tag", () => {
	test("text, colours and 'after the name' survive the round trip", async () => {
		const created = await submit(
			designed(
				{
					color: "FF0000",
					kind: "name-tag",
					tagAfterName: true,
					tagText: "Hot#00FF00Shot",
				},
				// The item name is the tag: whatever the client sent is replaced.
				{ itemName: "ignored" }
			)
		);
		expect(created.status).toBe(201);
		const detail = await detailOf(created.body.id);
		expect(detail.submission).toMatchObject({
			itemFunction: "ff0000",
			itemName: "*Hot#00ff00Shot",
			itemType: "Name Tag",
		});
		expect(detail.design).toMatchObject({
			color: "ff0000",
			kind: "name-tag",
			tagAfterName: true,
			tagText: "Hot#00ff00Shot",
		});
	});

	test("a tag the game could not show is refused", async () => {
		const tag = (tagText: string) =>
			submit(designed({ color: "ffffff", kind: "name-tag", tagText }));
		// 63 bytes with the colour codes: 7 per change.
		expect((await tag("x".repeat(63))).status).toBe(201);
		expect((await tag("x".repeat(64))).code).toBe("TAG_INVALID");
		expect((await tag(`${"x".repeat(50)}#ff0000${"y".repeat(7)}`)).code).toBe(
			"TAG_INVALID"
		);
		expect((await tag("   ")).code).toBe("TAG_INVALID");
		expect((await tag("no * stars")).code).toBe("TAG_INVALID");
		expect((await tag("no # hash")).code).toBe("TAG_INVALID");
		const noColour = await submit(
			designed({ kind: "name-tag", tagText: "Hi" })
		);
		expect(noColour.code).toBe("DESIGN_COLOR_REQUIRED");
	});
});

describe("editing a designed submission", () => {
	test("the form edits what is around the design, never the design", async () => {
		const created = await submit(
			designed({ color: "64e765", kind: "hud-title", tagText: "Rocket Man" })
		);
		const { id } = created.body;
		const edited = await call(
			"PATCH",
			`/submissions/${id}`,
			author,
			// The form also tries another item type and a new design.
			formEdit({
				designer: { color: "ff0000", kind: "hud-title", tagText: "Admin" },
				itemType: "Others",
			})
		);
		expect(edited.status).toBe(200);
		const doc = await WorkshopSubmissionModel.findById(id).lean();
		expect(doc).toMatchObject({
			itemFunction: "#64E765|Rocket Man",
			itemName: "Renamed",
			itemRarity: "Epic",
			itemType: "Hud Title",
			title: "Edited title",
		});
		expect(await WorkshopDesignModel.countDocuments({ workshopId: id })).toBe(
			1
		);
		const asWeapon = await call(
			"PATCH",
			`/submissions/${id}`,
			author,
			formEdit({ type: "Weapon" })
		);
		expect([asWeapon.status, asWeapon.code]).toEqual([422, "DESIGN_LOCKED"]);
	});

	test("an edit without colours keeps the stored function of an old item", async () => {
		const doc = await WorkshopSubmissionModel.create({
			itemFunction: "ff8800",
			itemName: "Legacy chat dye",
			itemType: "Chat Dye",
			title: "Imported",
			type: "Item",
			userId: author.id,
		});
		const id = String(doc._id);
		const edited = await call(
			"PATCH",
			`/submissions/${id}`,
			author,
			formEdit({ itemType: "Chat Dye" })
		);
		expect(edited.status).toBe(200);
		expect(
			(await WorkshopSubmissionModel.findById(id).lean())?.itemFunction
		).toBe("ff8800");
		// An old client that still sends the colour changes it.
		const recoloured = await call(
			"PATCH",
			`/submissions/${id}`,
			author,
			formEdit({ chatdyeColor: "0088ff", itemType: "Chat Dye" })
		);
		expect(recoloured.status).toBe(200);
		expect(
			(await WorkshopSubmissionModel.findById(id).lean())?.itemFunction
		).toBe("0088ff");
		expect((await detailOf(id)).design).toMatchObject({ color: "0088ff" });
	});

	test("a designer body on a weapon is refused", async () => {
		const res = await submit(
			designed({ color: "ffffff", kind: "chat-dye" }, { type: "Weapon" })
		);
		expect([res.status, res.code]).toEqual([422, "DESIGN_NEEDS_ITEM"]);
	});
});

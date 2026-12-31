// An edit of an accepted submission changes its page only: what staff voted on
// (type, item, weapon, map, files) stays as they accepted it.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { clearTestDatabase } from "../../testing/db";
import {
	call,
	db,
	makeUser,
	oid,
	seedSubmission,
	type TestUser,
} from "../../testing/workshop-social";

const { listAcceptedWorkshopItems } = await import(
	"../../services/inventory/staff-items/workshop-backfill"
);

const { WorkshopStatModel, WorkshopSubmissionModel } = db;

setDefaultTimeout(60_000);

const page = {
	changelog: { description: "", title: "New text" },
	description: "Better text",
	screenshots: [{ url: "https://img.test/shot.png" }],
	tags: ["Fun"],
	thumbnail: "https://img.test/new.png",
	title: "Better title",
};

/** The form of a name tag, sent for a submission of another kind. */
const asNameTag = {
	...page,
	file: "https://example.test/other.zip",
	itemDescription: "Mine",
	itemImage: "https://img.test/tag.png",
	itemName: "Name Tag: Wombat",
	itemPrice: 1,
	itemRarity: "Rare",
	itemType: "Name Tag",
	nametagColor: "E7B53B",
	type: "Item",
};

let maker: TestUser;
let mod: TestUser;

beforeAll(async () => {
	await clearTestDatabase();
	maker = await makeUser();
	mod = await makeUser("mod");
	await makeUser("admin"); // the shop job names an admin
});

beforeEach(async () => {
	await WorkshopSubmissionModel.deleteMany({});
	await WorkshopStatModel.deleteMany({});
});

const edit = (id: string, user: TestUser, body: Record<string, unknown>) =>
	call("PATCH", `/submissions/${id}`, user, body);

const read = (id: string) => WorkshopSubmissionModel.findById(id).lean();

describe("an edit of an accepted submission", () => {
	test("changes its page and never what it is, also for staff", async () => {
		const id = await seedSubmission(maker, {
			file: "https://example.test/map.zip",
			mapTypes: ["Koth"],
			result: "accepted",
			type: "Map",
		});
		for (const user of [maker, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: one edit after another
			const reply = await edit(id, user, asNameTag);
			expect(reply.status).toBe(200);
			expect(await read(id)).toMatchObject({
				description: "Better text",
				file: "https://example.test/map.zip",
				mapTypes: ["Koth"],
				result: "accepted",
				tags: ["Fun"],
				thumbnail: "https://img.test/new.png",
				title: "Better title",
				type: "Map",
			});
		}
		expect((await read(id))?.itemType || "").toBe("");
		expect(
			await db.WorkshopDesignModel.countDocuments({ workshopId: oid(id) })
		).toBe(0);
		expect(await listAcceptedWorkshopItems()).toMatchObject({ listed: 0 });
	});

	test("keeps the values and the price of an item", async () => {
		const item = {
			itemFunction: "",
			itemImage: "https://img.test/badge.png",
			itemName: "Wombat Badge",
			itemPrice: 42_000,
			itemRarity: "Rare",
			itemType: "Badge",
			type: "Item",
		};
		const id = await seedSubmission(maker, { ...item, result: "accepted" });
		expect((await edit(id, maker, asNameTag)).status).toBe(200);
		expect(await read(id)).toMatchObject({ ...item, title: "Better title" });
	});

	test("keeps the stats of a weapon", async () => {
		const id = await seedSubmission(maker, {
			result: "accepted",
			type: "Weapon",
			weaponName: "Wombat Bat",
		});
		await WorkshopStatModel.create({
			description: "+10% damage",
			position: 0,
			type: "Positive",
			workshopId: oid(id),
		});
		const reply = await edit(id, maker, {
			...page,
			type: "Weapon",
			weaponName: "Other",
			weaponStats: [{ description: "+900% damage", type: "Positive" }],
		});
		expect(reply.status).toBe(200);
		expect((await read(id))?.weaponName).toBe("Wombat Bat");
		const stats = await WorkshopStatModel.find({ workshopId: oid(id) }).lean();
		expect(stats.map((stat) => stat.description)).toEqual(["+10% damage"]);
	});
});

test("an edit never undoes one that was saved while its form was open", async () => {
	const id = await seedSubmission(maker, { result: "pending", type: "Map" });
	const lastChange = async () => {
		const { body } = await call<{ changelogs: { id: string }[] }>(
			"GET",
			`/submissions/${id}`,
			maker
		);
		return body.changelogs.at(-1)?.id ?? null;
	};
	// Both open the form: nobody has edited it yet.
	const opened = await lastChange();
	expect(opened).toBe(null);
	const form = { ...page, lastChangeId: opened, type: "Map" };
	const first = await edit(id, mod, { ...form, title: "By staff" });
	expect(first.status).toBe(200);

	const late = await edit(id, maker, { ...form, title: "By its maker" });
	expect(late).toMatchObject({ code: "CONFLICT", status: 409 });
	expect((await read(id))?.title).toBe("By staff");

	// Opened again, it saves.
	const again = await edit(id, maker, {
		...form,
		lastChangeId: await lastChange(),
		title: "By its maker",
	});
	expect(again.status).toBe(200);
	expect((await read(id))?.title).toBe("By its maker");
});

test("one that waits for staff still changes in full", async () => {
	const id = await seedSubmission(maker, { result: "pending", type: "Map" });
	const reply = await edit(id, maker, {
		...page,
		file: "https://example.test/b.zip",
		type: "Other",
	});
	expect(reply.status).toBe(200);
	expect(await read(id)).toMatchObject({
		file: "https://example.test/b.zip",
		result: "pending",
		type: "Other",
	});
});

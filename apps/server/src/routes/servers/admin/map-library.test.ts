// Maps manager, library: bulk add skips duplicates, rename and thumbnail,
// the rename conflict, delete, and the staff log row of each.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	StaffBulkAddResult,
	StaffMap,
} from "@hype/contracts/staff-maps-commands";

import {
	buildApp,
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	logMessages,
	STAFF_STEAM,
	send,
} from "./maps-commands.testing";

const { NewMapModel } = db;
const admin = buildApp("admin");
const mod = buildApp("mod");

beforeAll(connect, 60_000);
beforeEach(freshData);
afterAll(disconnect);

describe("map library", () => {
	test("bulk add skips names already in the library and repeats in the paste", async () => {
		await NewMapModel.create({ map: "cp_dustbowl" });
		const res = await send(admin, "POST", "/admin/maps/bulk", {
			text: "mvm_coaltown\nCP_Dustbowl\n\nmvm_coaltown\nkoth_harvest_final\n",
		});
		expect(res.status).toBe(201);
		expect((await res.json()) as StaffBulkAddResult).toEqual({
			inserted: 2,
			skipped: 2,
		});
		const names = (await NewMapModel.find({}).sort({ map: 1 }).lean()).map(
			(m) => m.map
		);
		expect(names).toEqual([
			"cp_dustbowl",
			"koth_harvest_final",
			"mvm_coaltown",
		]);
		const [log] = await logMessages();
		expect(log).toContain(
			"added 2 map(s) to the library (mvm_coaltown, koth_harvest_final); skipped 2 already there"
		);
		expect(log).toContain(STAFF_STEAM);

		// The same paste again adds nothing.
		const again = await send(admin, "POST", "/admin/maps/bulk", {
			text: "mvm_coaltown\nkoth_harvest_final",
		});
		expect(again.status).toBe(201);
		expect((await again.json()) as StaffBulkAddResult).toEqual({
			inserted: 0,
			skipped: 2,
		});
		expect(await NewMapModel.countDocuments({})).toBe(3);
		expect((await logMessages())[1]).toContain(
			"pasted 2 map name(s); all were already in the library, none added"
		);
	});

	test("bulk add refuses a line that is not a map name; nothing is added", async () => {
		const res = await send(admin, "POST", "/admin/maps/bulk", {
			text: "mvm_coaltown\nnot a map!",
		});
		expect(res.status).toBe(400);
		expect(await NewMapModel.countDocuments({})).toBe(0);
		expect(await logMessages()).toEqual([]);
		expect(
			(await send(admin, "POST", "/admin/maps/bulk", { text: " \n " })).status
		).toBe(400);
	});

	test("rename and thumbnail: saved, read back and logged with before and after", async () => {
		const doc = await NewMapModel.create({ map: "mvm_ghost_town" });
		const res = await send(admin, "PATCH", `/admin/maps/${doc._id}`, {
			map: "mvm_ghost_town_rc2",
			thumbnailUrl: "https://cdn.example.com/ghost.jpg",
		});
		expect(res.status).toBe(200);
		expect((await res.json()) as StaffMap).toEqual({
			addedAt: expect.any(String),
			id: String(doc._id),
			map: "mvm_ghost_town_rc2",
			thumbnailUrl: "https://cdn.example.com/ghost.jpg",
		});
		const stored = await NewMapModel.findById(doc._id).lean();
		expect(stored?.map).toBe("mvm_ghost_town_rc2");
		expect(stored?.thumbnailUrl).toBe("https://cdn.example.com/ghost.jpg");
		expect(await logMessages()).toEqual([
			expect.stringContaining(
				`edited map mvm_ghost_town (${doc._id}): name "mvm_ghost_town" -> "mvm_ghost_town_rc2", thumbnail "" -> "https://cdn.example.com/ghost.jpg"`
			),
		]);

		// The older body (thumbnail only) still works and keeps the name.
		const cleared = await send(admin, "PATCH", `/admin/maps/${doc._id}`, {
			thumbnailUrl: "",
		});
		expect(((await cleared.json()) as StaffMap).map).toBe("mvm_ghost_town_rc2");
		expect((await NewMapModel.findById(doc._id).lean())?.thumbnailUrl).toBe("");
		expect((await logMessages())[1]).toContain(
			'thumbnail "https://cdn.example.com/ghost.jpg" -> ""'
		);
	});

	test("rename to a name another map has → 409 MAP_NAME_TAKEN (case ignored)", async () => {
		await NewMapModel.create({ map: "cp_dustbowl" });
		const doc = await NewMapModel.create({ map: "cp_gravelpit" });
		const res = await send(admin, "PATCH", `/admin/maps/${doc._id}`, {
			map: "CP_DUSTBOWL",
		});
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("MAP_NAME_TAKEN");
		expect((await NewMapModel.findById(doc._id).lean())?.map).toBe(
			"cp_gravelpit"
		);
		expect(await logMessages()).toEqual([]);
		// Changing only the case of its own name is allowed.
		const own = await send(admin, "PATCH", `/admin/maps/${doc._id}`, {
			map: "CP_Gravelpit",
		});
		expect(own.status).toBe(200);
		expect((await NewMapModel.findById(doc._id).lean())?.map).toBe(
			"CP_Gravelpit"
		);
	});

	test("validation: bad name, http thumbnail and an empty body are 400; unknown id 404", async () => {
		const doc = await NewMapModel.create({ map: "cp_gravelpit" });
		for (const body of [
			{ map: "cp gravel pit" },
			{ thumbnailUrl: "http://cdn.example.com/a.jpg" },
			{},
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await send(admin, "PATCH", `/admin/maps/${doc._id}`, body);
			expect({ body, status: res.status }).toEqual({ body, status: 400 });
		}
		const missing = await send(
			admin,
			"PATCH",
			`/admin/maps/${new db.mongoose.Types.ObjectId()}`,
			{ map: "cp_other" }
		);
		expect(missing.status).toBe(404);
	});

	test("delete removes the map and logs its name; a mod cannot write", async () => {
		const doc = await NewMapModel.create({ map: "pl_upward" });
		expect((await send(mod, "DELETE", `/admin/maps/${doc._id}`)).status).toBe(
			403
		);
		expect(
			(await send(mod, "POST", "/admin/maps/bulk", { text: "cp_x" })).status
		).toBe(403);
		expect(
			(
				await send(mod, "PATCH", `/admin/maps/${doc._id}`, {
					map: "pl_upward_b2",
				})
			).status
		).toBe(403);
		expect((await NewMapModel.find({}).lean()).map((m) => m.map)).toEqual([
			"pl_upward",
		]);
		const res = await send(admin, "DELETE", `/admin/maps/${doc._id}`);
		expect(res.status).toBe(200);
		expect(await NewMapModel.exists({ _id: doc._id })).toBeNull();
		expect(await logMessages()).toEqual([
			expect.stringContaining(
				`deleted map pl_upward from the library (${doc._id})`
			),
		]);
		expect((await send(admin, "DELETE", `/admin/maps/${doc._id}`)).status).toBe(
			404
		);
	});
});

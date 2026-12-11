// Maps manager, requests: the page-mode list with counts per status and `q`,
// decisions with a note to the player (reject needs one), the reviewer, and
// reopening.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	MapRequestStatus,
	MapRequestType,
	StaffMapRequest,
	StaffMapRequestList,
} from "@hype/contracts/staff-maps-commands";

import {
	buildApp,
	connect,
	db,
	disconnect,
	freshData,
	logMessages,
	PLAYER_ID,
	PLAYER_STEAM,
	STAFF_ID,
	send,
} from "./maps-commands.testing";

const { MapRequestModel, mongoose } = db;
const mod = buildApp("mod");

beforeAll(connect, 60_000);
beforeEach(freshData);
afterAll(disconnect);

const request = (
	mapName: string,
	status: MapRequestStatus = "open",
	type: MapRequestType = "Map Addition"
) =>
	MapRequestModel.create({
		link: "",
		mapName,
		reason: "Plays well with six players",
		status,
		steamId: PLAYER_STEAM,
		type,
		userId: PLAYER_ID,
	});

const list = async (query = "") =>
	(await (
		await send(mod, "GET", `/admin/map-requests${query}`)
	).json()) as StaffMapRequestList;

describe("map requests: list", () => {
	test("page shape, explicit rows, counts per status", async () => {
		await request("mvm_hoovydam");
		await request("mvm_mannhattan", "open", "Map Update");
		await request("koth_lakeside_final", "accepted");
		await request("cp_orange_x3", "rejected", "Map Removal");
		await request("mvm_(special).v2", "done");

		const all = await list();
		expect(all.counts).toEqual({
			accepted: 1,
			all: 5,
			done: 1,
			open: 2,
			rejected: 1,
		});
		expect({
			limit: all.limit,
			page: all.page,
			pages: all.pages,
			total: all.total,
		}).toEqual({ limit: 20, page: 1, pages: 1, total: 5 });
		// Newest first; an explicit row with no `_id`.
		expect(all.items[0]).toEqual({
			createdAt: expect.any(String),
			id: expect.any(String),
			link: "",
			mapName: "mvm_(special).v2",
			reason: "Plays well with six players",
			requester: { avatar: "", id: String(PLAYER_ID), name: "Requester" },
			reviewedAt: null,
			reviewer: null,
			reviewNote: "",
			status: "done",
			steamId: PLAYER_STEAM,
			type: "Map Addition",
		});
		// `status=all` is the same as no status.
		expect((await list("?status=all")).total).toBe(5);
	});

	test("status filter and pages", async () => {
		await request("mvm_hoovydam");
		await request("mvm_mannhattan");
		await request("koth_lakeside_final", "accepted");

		const open = await list("?status=open&limit=1");
		expect(open.items.map((i) => i.mapName)).toEqual(["mvm_mannhattan"]);
		expect({ pages: open.pages, total: open.total }).toEqual({
			pages: 2,
			total: 2,
		});
		const second = await list("?status=open&limit=1&page=2");
		expect(second.items.map((i) => i.mapName)).toEqual(["mvm_hoovydam"]);
		// The counts do not depend on the status being looked at.
		expect(second.counts).toEqual({
			accepted: 1,
			all: 3,
			done: 0,
			open: 2,
			rejected: 0,
		});
		expect(
			(await send(mod, "GET", "/admin/map-requests?status=nope")).status
		).toBe(400);
	});

	test("sort: newest first by default, oldest first on request", async () => {
		await request("mvm_first");
		await request("mvm_second");
		await request("mvm_third", "accepted");
		const names = async (query: string) =>
			(await list(query)).items.map((i) => i.mapName);
		expect(await names("")).toEqual(["mvm_third", "mvm_second", "mvm_first"]);
		expect(await names("?sort=newest")).toEqual([
			"mvm_third",
			"mvm_second",
			"mvm_first",
		]);
		expect(await names("?sort=oldest")).toEqual([
			"mvm_first",
			"mvm_second",
			"mvm_third",
		]);
		// With a status and pages.
		expect(await names("?sort=oldest&status=open&limit=1&page=2")).toEqual([
			"mvm_second",
		]);
		expect(
			(await send(mod, "GET", "/admin/map-requests?sort=name")).status
		).toBe(400);
	});

	test("type filter: only that kind of request; the counts follow it", async () => {
		await request("mvm_hoovydam");
		await request("mvm_mannhattan", "open", "Map Update");
		await request("cp_orange_x3", "rejected", "Map Removal");
		await request("koth_old", "open", "Map Removal");

		const removals = await list(`?type=${encodeURIComponent("Map Removal")}`);
		expect(removals.items.map((i) => [i.mapName, i.type])).toEqual([
			["koth_old", "Map Removal"],
			["cp_orange_x3", "Map Removal"],
		]);
		expect(removals.counts).toEqual({
			accepted: 0,
			all: 2,
			done: 0,
			open: 1,
			rejected: 1,
		});
		const openUpdates = await list(
			`?status=open&type=${encodeURIComponent("Map Update")}`
		);
		expect(openUpdates.items.map((i) => i.mapName)).toEqual(["mvm_mannhattan"]);
		expect(openUpdates.total).toBe(1);
		expect((await list("?type=all")).total).toBe(4);
		expect(
			(await send(mod, "GET", "/admin/map-requests?type=Map%20Wish")).status
		).toBe(400);
	});

	test("q: part of the map name, any case, taken literally; counts follow it", async () => {
		await request("mvm_hoovydam");
		await request("koth_lakeside_final", "accepted");
		await request("mvm_(special).v2", "done");

		const found = await list("?q=MVM_");
		expect(found.items.map((i) => i.mapName).sort()).toEqual([
			"mvm_(special).v2",
			"mvm_hoovydam",
		]);
		expect(found.counts).toEqual({
			accepted: 0,
			all: 2,
			done: 1,
			open: 1,
			rejected: 0,
		});
		expect(found.total).toBe(2);
		// With a status too.
		expect(
			(await list("?q=mvm&status=done")).items.map((i) => i.mapName)
		).toEqual(["mvm_(special).v2"]);
		// Regex characters are not patterns.
		expect(
			(await list(`?q=${encodeURIComponent("(special).")}`)).items.map(
				(i) => i.mapName
			)
		).toEqual(["mvm_(special).v2"]);
		const none = await list(`?q=${encodeURIComponent(".*")}`);
		expect({ items: none.items, total: none.total }).toEqual({
			items: [],
			total: 0,
		});
	});
});

describe("map requests: decisions", () => {
	const patch = (id: unknown, body: unknown) =>
		send(mod, "PATCH", `/admin/map-requests/${id}`, body);

	test("accept with a note: reviewer, time and note are returned, listed and logged", async () => {
		const doc = await request("mvm_hoovydam");
		const res = await patch(doc._id, {
			note: "Going on MvM #2 this week.",
			status: "accepted",
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as StaffMapRequest;
		expect(body.status).toBe("accepted");
		expect(body.reviewer).toEqual({ name: "Staff" });
		expect(body.reviewNote).toBe("Going on MvM #2 this week.");
		expect(body.reviewedAt).toEqual(expect.any(String));

		const listed = await list("?status=accepted");
		expect(listed.items[0]?.reviewer).toEqual({ name: "Staff" });
		expect(listed.items[0]?.reviewedAt).toBe(body.reviewedAt);
		expect(await logMessages()).toEqual([
			expect.stringContaining(
				`accepted map request mvm_hoovydam (Map Addition, by ${PLAYER_STEAM}, ${doc._id}) (open -> accepted) note: "Going on MvM #2 this week."`
			),
		]);
	});

	test("reject needs a note; with one it is saved for the player", async () => {
		const doc = await request("cp_orange_x3");
		for (const note of [undefined, "", "  ", "no"]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await patch(doc._id, { note, status: "rejected" });
			expect({ note, status: res.status }).toEqual({ note, status: 400 });
		}
		expect((await MapRequestModel.findById(doc._id).lean())?.status).toBe(
			"open"
		);
		expect(await logMessages()).toEqual([]);

		const res = await patch(doc._id, {
			note: "Too large for our 24 slot servers.",
			status: "rejected",
		});
		expect(res.status).toBe(200);
		const stored = await MapRequestModel.findById(doc._id).lean();
		expect(stored?.status).toBe("rejected");
		expect(stored?.reviewNote).toBe("Too large for our 24 slot servers.");
		expect(String(stored?.reviewedBy)).toBe(String(STAFF_ID));
		expect((await logMessages())[0]).toContain("(open -> rejected)");
	});

	test("an accept needs no note; a note over 1000 characters is refused", async () => {
		const doc = await request("mvm_hoovydam");
		expect(
			(await patch(doc._id, { note: "x".repeat(1001), status: "accepted" }))
				.status
		).toBe(400);
		const res = await patch(doc._id, { status: "accepted" });
		expect(res.status).toBe(200);
		expect(((await res.json()) as StaffMapRequest).reviewNote).toBe("");
		expect((await logMessages())[0]).not.toContain("note:");
	});

	test("mark done, then reopen: reopening clears the decision and its note", async () => {
		const doc = await request("koth_lakeside_final", "accepted");
		const done = await patch(doc._id, { note: "Live now.", status: "done" });
		expect(((await done.json()) as StaffMapRequest).status).toBe("done");
		const reopened = await patch(doc._id, { note: "ignored", status: "open" });
		const body = (await reopened.json()) as StaffMapRequest;
		expect({
			reviewedAt: body.reviewedAt,
			reviewer: body.reviewer,
			reviewNote: body.reviewNote,
			status: body.status,
		}).toEqual({
			reviewedAt: null,
			reviewer: null,
			reviewNote: "",
			status: "open",
		});
		const stored = await MapRequestModel.findById(doc._id).lean();
		expect(stored?.reviewedBy ?? null).toBeNull();
		const messages = await logMessages();
		expect(messages[0]).toContain(
			"marked done map request koth_lakeside_final"
		);
		expect(messages[0]).toContain("(accepted -> done)");
		expect(messages[1]).toContain("reopened map request koth_lakeside_final");
		expect(messages[1]).toContain("(done -> open)");
		expect(messages[1]).not.toContain("ignored");
	});

	test("unknown request → 404; a player → 403", async () => {
		expect(
			(await patch(new mongoose.Types.ObjectId(), { status: "done" })).status
		).toBe(404);
		const doc = await request("mvm_hoovydam");
		const user = buildApp("user");
		expect((await send(user, "GET", "/admin/map-requests")).status).toBe(403);
		expect(
			(
				await send(user, "PATCH", `/admin/map-requests/${doc._id}`, {
					status: "accepted",
				})
			).status
		).toBe(403);
	});
});

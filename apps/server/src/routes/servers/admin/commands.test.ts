// Commands manager: a command name exists once (409 COMMAND_EXISTS, case
// ignored), paste many skips duplicates and counts them, and every write
// leaves a specific staff log row. The public list keeps its shape.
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
	StaffCommand,
} from "@hype/contracts/staff-maps-commands";

import {
	buildApp,
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	logMessages,
	send,
} from "./maps-commands.testing";

const { ServerCommandModel } = db;
const admin = buildApp("admin");
const mod = buildApp("mod");

beforeAll(connect, 60_000);
beforeEach(freshData);
afterAll(disconnect);

describe("chat commands", () => {
	test("add one: saved and logged; the same name in another case → 409 COMMAND_EXISTS", async () => {
		const res = await send(admin, "POST", "/admin/commands", {
			alias: "!rockthevote",
			category: "Voting",
			command: "!rtv",
			description: "Vote to change the map",
		});
		expect(res.status).toBe(201);
		const body = (await res.json()) as StaffCommand;
		expect(body).toEqual({
			alias: "!rockthevote",
			category: "Voting",
			command: "!rtv",
			description: "Vote to change the map",
			id: expect.any(String),
		});
		expect(await logMessages()).toEqual([
			expect.stringContaining(
				`added chat command !rtv (category Voting, alias !rockthevote, ${body.id})`
			),
		]);

		const dup = await send(admin, "POST", "/admin/commands", {
			command: "!RTV",
		});
		expect(dup.status).toBe(409);
		expect(await errorCode(dup)).toBe("COMMAND_EXISTS");
		expect(await ServerCommandModel.countDocuments({})).toBe(1);
		expect(
			(await send(admin, "POST", "/admin/commands", { command: " " })).status
		).toBe(400);
		expect(await logMessages()).toHaveLength(1);
	});

	test("a command with only a name goes under Miscellaneous", async () => {
		const res = await send(admin, "POST", "/admin/commands", {
			command: "!inbox",
		});
		expect(res.status).toBe(201);
		expect((await res.json()) as StaffCommand).toMatchObject({
			alias: "",
			category: "Miscellaneous",
			command: "!inbox",
			description: "",
		});
	});

	test("edit: before and after in the log; a name another command has → 409", async () => {
		const rtv = await ServerCommandModel.create({
			category: "Voting",
			command: "!rtv",
		});
		const nominate = await ServerCommandModel.create({
			category: "Voting",
			command: "!nominate",
		});
		const clash = await send(
			admin,
			"PATCH",
			`/admin/commands/${nominate._id}`,
			{ category: "Voting", command: "!Rtv" }
		);
		expect(clash.status).toBe(409);
		expect(await errorCode(clash)).toBe("COMMAND_EXISTS");
		expect(
			(await ServerCommandModel.findById(nominate._id).lean())?.command
		).toBe("!nominate");

		const res = await send(admin, "PATCH", `/admin/commands/${rtv._id}`, {
			alias: "!rockthevote",
			category: "Maps",
			command: "!rtv",
			description: "Vote to change the map",
		});
		expect(res.status).toBe(200);
		expect((await res.json()) as StaffCommand).toEqual({
			alias: "!rockthevote",
			category: "Maps",
			command: "!rtv",
			description: "Vote to change the map",
			id: String(rtv._id),
		});
		expect((await ServerCommandModel.findById(rtv._id).lean())?.category).toBe(
			"Maps"
		);
		expect(await logMessages()).toEqual([
			expect.stringContaining(
				`edited chat command !rtv (${rtv._id}): alias "" -> "!rockthevote", category "Voting" -> "Maps", description "" -> "Vote to change the map"`
			),
		]);
		// Its own name in another case is not a clash.
		const own = await send(admin, "PATCH", `/admin/commands/${rtv._id}`, {
			category: "Maps",
			command: "!RTV",
		});
		expect(own.status).toBe(200);
	});

	test("edit: an older text is refused and changes nothing", async () => {
		// An old command: no alias, no description.
		const { insertedId } = await ServerCommandModel.collection.insertOne({
			category: "Voting",
			command: "!rtv",
		});
		const path = `/admin/commands/${insertedId}`;
		const loaded = {
			alias: "",
			category: "Voting",
			command: "!rtv",
			description: "",
		};
		const theirs = { ...loaded, description: "Theirs" };
		const saved = await send(admin, "PATCH", path, { ...theirs, loaded });
		expect(saved.status).toBe(200);
		expect((await saved.json()) as StaffCommand).toEqual({
			...theirs,
			id: String(insertedId),
		});

		const mine = { ...loaded, alias: "!mine" };
		const late = await send(admin, "PATCH", path, { ...mine, loaded });
		expect(late.status).toBe(409);
		expect(await errorCode(late)).toBe("COMMAND_CHANGED");
		expect(await ServerCommandModel.findById(insertedId).lean()).toMatchObject(
			theirs
		);
		expect(await logMessages()).toHaveLength(1);

		const again = await send(admin, "PATCH", path, { ...mine, loaded: theirs });
		expect(again.status).toBe(200);
		await ServerCommandModel.deleteOne({ _id: insertedId });
		const gone = await send(admin, "PATCH", path, { ...mine, loaded: mine });
		expect(gone.status).toBe(404);
	});

	test("delete logs the command; a mod cannot write", async () => {
		const doc = await ServerCommandModel.create({
			category: "Voting",
			command: "!rtv",
		});
		for (const [method, path, body] of [
			["DELETE", `/admin/commands/${doc._id}`, undefined],
			["POST", "/admin/commands", { command: "!x" }],
			["POST", "/admin/commands/bulk", { text: "!x" }],
			["PATCH", `/admin/commands/${doc._id}`, { command: "!y" }],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await send(mod, method, path, body);
			expect({ method, path, status: res.status }).toEqual({
				method,
				path,
				status: 403,
			});
		}
		expect(
			(await ServerCommandModel.find({}).lean()).map((c) => c.command)
		).toEqual(["!rtv"]);

		const res = await send(admin, "DELETE", `/admin/commands/${doc._id}`);
		expect(res.status).toBe(200);
		expect(await ServerCommandModel.countDocuments({})).toBe(0);
		expect(await logMessages()).toEqual([
			expect.stringContaining(
				`deleted chat command !rtv (category Voting, ${doc._id})`
			),
		]);
		expect(
			(await send(admin, "DELETE", `/admin/commands/${doc._id}`)).status
		).toBe(404);
	});

	test("paste many: duplicates are skipped and counted; a bad line stops it", async () => {
		await ServerCommandModel.create({ category: "Voting", command: "!rtv" });
		const res = await send(admin, "POST", "/admin/commands/bulk", {
			text: [
				"!RTV|!rockthevote|Vote to change the map|Voting",
				"!rank|!pos, !level|Show your rank|Profile",
				"!rank||Again|Profile",
				"",
				"!inbox||Open your notifications",
			].join("\n"),
		});
		expect(res.status).toBe(201);
		expect((await res.json()) as StaffBulkAddResult).toEqual({
			inserted: 2,
			skipped: 2,
		});
		const stored = await ServerCommandModel.find({})
			.sort({ command: 1 })
			.lean();
		expect(stored.map((c) => [c.command, c.category])).toEqual([
			["!inbox", "Miscellaneous"],
			["!rank", "Profile"],
			["!rtv", "Voting"],
		]);
		expect(stored[1]?.alias).toBe("!pos, !level");
		expect(await logMessages()).toEqual([
			expect.stringContaining(
				"added 2 chat command(s) from a paste (!rank, !inbox); skipped 2 already in the list"
			),
		]);

		// The same paste again: nothing new, all counted as skipped.
		const again = await send(admin, "POST", "/admin/commands/bulk", {
			text: "!rank\n!inbox",
		});
		expect((await again.json()) as StaffBulkAddResult).toEqual({
			inserted: 0,
			skipped: 2,
		});

		const bad = await send(admin, "POST", "/admin/commands/bulk", {
			text: "!ok||fine|Misc\n|!alias|no command|Misc",
		});
		expect(bad.status).toBe(400);
		expect(await ServerCommandModel.countDocuments({})).toBe(3);
	});
});

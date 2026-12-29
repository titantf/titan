// The import of the Multi-Mod game modes (titantf/titan#690): who may run it,
// that it creates what is missing once, leaves the game modes staff have alone,
// puts nothing in a template and says which lines it could not take.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type { ServerConfig } from "@hype/contracts/staff-server-configs";
import type {
	MultiModImport,
	MultiModList,
} from "@hype/contracts/staff-server-multi-mod";

import {
	buildApp,
	connect,
	db,
	disconnect,
	freshData,
	logMessages,
	STAFF_STEAM,
	send,
} from "./maps-commands.testing";

const { ServerConfigModel, ServerConfigVersionModel, ServerTemplateModel } = db;
const admin = buildApp("admin");
const mod = buildApp("mod");
const BASE = "/admin/configs";
const PATH = `${BASE}/multi-mod`;
/** An import saves some fifty game modes, each in its own transaction. */
const SLOW = 60_000;

beforeAll(connect, 60_000);
beforeEach(freshData);
afterAll(disconnect);

async function list() {
	const res = await send(mod, "GET", PATH);
	expect(res.status).toBe(200);
	return ((await res.json()) as MultiModList).items;
}

async function runImport() {
	const res = await send(admin, "POST", PATH);
	expect(res.status).toBe(200);
	return (await res.json()) as MultiModImport;
}

async function createPack(name: string, matches: string[]) {
	const res = await send(admin, "POST", `${BASE}/packs`, { matches, name });
	expect(res.status).toBe(201);
	return (await res.json()) as ServerConfig;
}

describe("roles", () => {
	test("a player sees nothing, a mod looks, only an admin imports", async () => {
		const user = buildApp("user");
		expect((await send(user, "GET", PATH)).status).toBe(403);
		expect((await send(user, "POST", PATH)).status).toBe(403);
		expect((await send(mod, "POST", PATH)).status).toBe(403);
		expect((await list()).length).toBeGreaterThan(0);
		expect(await ServerConfigModel.countDocuments({})).toBe(0);
	});
});

describe("import", () => {
	test(
		"creates every game mode once, in no template, with a log row each",
		async () => {
			const names = (await list()).map((item) => item.name);
			expect(names).toEqual(
				expect.arrayContaining(["Freak Fortress x10", "Prop Hunt", "TF2 Ware"])
			);

			const first = await runImport();
			expect(first.created).toEqual(names);
			expect(first.items.every((item) => item.existing)).toBe(true);
			expect(await ServerTemplateModel.countDocuments({})).toBe(0);
			const rows = await logMessages();
			expect(rows).toHaveLength(names.length);
			expect(rows[0]).toContain(`created game mode ${names[0]} (`);
			expect(rows[0]).toContain("from the Multi-Mod files");
			expect(rows[0]).toContain(STAFF_STEAM);

			expect((await runImport()).created).toEqual([]);
			expect(await ServerConfigModel.countDocuments({})).toBe(names.length);
			expect(await ServerConfigVersionModel.countDocuments({})).toBe(
				names.length
			);
			// It created nothing, so the staff log only says that the import ran.
			const after = await logMessages();
			expect(after).toHaveLength(names.length + 1);
			expect(after.at(-1)).toContain("/configs/multi-mod");
		},
		SLOW
	);

	test(
		"leaves a game mode of staff alone, also under another name",
		async () => {
			const hunt = await createPack("prop hunt", ["ph_*"]);
			const race = await createPack("Our karts", ["KART_*"]);
			const before = await list();
			const existing = (name: string) =>
				before.find((item) => item.name === name)?.existing;
			expect(existing("Prop Hunt")).toEqual({
				key: hunt.key,
				name: "prop hunt",
			});
			expect(existing("Kart Racing")).toEqual({
				key: race.key,
				name: "Our karts",
			});

			const { created } = await runImport();
			expect(created).toHaveLength(before.length - 2);
			expect(created).not.toContain("Prop Hunt");
			expect(created).not.toContain("Kart Racing");
			for (const pack of [hunt, race]) {
				// biome-ignore lint/performance/noAwaitInLoops: two reads
				const now = await send(mod, "GET", `${BASE}/${pack.key}`);
				expect(await now.json()).toEqual(pack);
			}
		},
		SLOW
	);

	test(
		"goes on where an import stopped",
		async () => {
			const { created } = await runImport();
			await ServerConfigModel.deleteOne({ name: "Prop Hunt" });
			expect(created).toContain("Prop Hunt");
			expect((await runImport()).created).toEqual(["Prop Hunt"]);
		},
		SLOW
	);
});

test("the lines a game mode cannot hold are named", async () => {
	const lines = (await list()).flatMap((item) => item.leftOut);
	expect(lines).toContain('freakfortress/vsh_.cfg: sm_tf2x10_setmod "vshff2"');
	expect(lines).toContain("load_base.cfg: exec server.cfg");
});

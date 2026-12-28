// The game server's side of plugin uploads (titantf/titan#1749): its own file
// list and files only, what it says it installed, and the way back when a
// version does not load.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { emptyTargets } from "@hype/contracts/staff-plugin-uploads";
import {
	GameServerModel,
	mongoose,
	PluginUploadModel,
	PluginUploadServerModel,
	ServerConfigModel,
	ServerLogModel,
	ServerTemplateModel,
} from "@hype/db";
import {
	ConfigsCurrentResponse,
	PluginUploadManifest,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../../game/testing/setup";
import { createSimServer, type SimServer } from "../../game/testing/sim";
import { deletePack } from "../configs";
import { recordPluginReport } from "../plugins";
import { readUpload } from "./read";
import { fakeSmx } from "./smx-fixture.testing";
import { sha256Of } from "./storage";
import { saveUpload, setTargets } from "./write";

let app: App;
const UPLOADS = "/plugins/uploads";
const noLog = () => Promise.resolve();
const anyServer = () => Promise.resolve();

beforeAll(async () => {
	app = await setupGameTests();
}, 120_000);

beforeEach(clearGameDb);

const smx = (version: string) => fakeSmx({ name: "Rocket", version });

async function upload(
	version: string,
	targets: Partial<ReturnType<typeof emptyTargets>>,
	before: string | null = null
) {
	const seen = before
		? { id: before, revision: (await readUpload(before)).revision }
		: null;
	return saveUpload(
		{
			files: [
				{ bytes: smx(version), name: "plugins/rocket.smx" },
				{
					bytes: new TextEncoder().encode('"Games" {}'),
					name: "gamedata/rocket.txt",
				},
			],
			keep: true,
			seen,
			targets: { ...emptyTargets(), ...targets },
		},
		noLog,
		anyServer
	);
}

async function manifest(sim: SimServer) {
	const res = await sim.request("GET", UPLOADS);
	expect(res.status).toBe(200);
	return PluginUploadManifest.parse(await res.json()).uploads;
}

const report = (
	sim: SimServer,
	status: "failed" | "running",
	file = "rocket.smx"
) =>
	recordPluginReport(new mongoose.Types.ObjectId(sim.serverId), [
		{
			error: status === "failed" ? "Native Foo was not found" : "",
			file,
			name: file,
			status,
			version: "1.0",
		},
	]);

async function say(sim: SimServer, id: string, version: number | null) {
	const res = await sim.request("POST", `${UPLOADS}/state`, {
		map: "cp_dustbowl",
		mapAge: 60,
		uploads: [{ error: "", id, live: version !== null, version }],
	});
	expect(res.status).toBe(200);
}

const wentBackRows = async () =>
	(await ServerLogModel.find({}).lean())
		.map(({ message }) => message)
		.filter((message) => message?.includes("failed on"));

describe("what a server gets", () => {
	test("nothing without its own key", async () => {
		for (const path of [UPLOADS, `${UPLOADS}/files/${"a".repeat(64)}`]) {
			// biome-ignore lint/performance/noAwaitInLoops: two requests, in order
			expect((await app.request(`/api/game/v1${path}`)).status).toBe(401);
		}
		const state = await app.request(`/api/game/v1${UPLOADS}/state`, {
			body: JSON.stringify({ map: "", mapAge: null, uploads: [] }),
			headers: {
				authorization: "Bearer nope",
				"content-type": "application/json",
			},
			method: "POST",
		});
		expect(state.status).toBe(401);
	});

	test("its own files, and never another server's", async () => {
		const sim = await createSimServer(app);
		const other = await createSimServer(app);
		await upload("1.0", { serverIds: [sim.serverId] });
		const [mine] = await manifest(sim);
		expect(mine).toMatchObject({ name: "Rocket", version: 1 });
		expect(mine?.files.map(({ path }) => path).sort()).toEqual([
			"gamedata/rocket.txt",
			"plugins/rocket.smx",
		]);
		expect(await manifest(other)).toEqual([]);

		const sha = sha256Of(smx("1.0"));
		const res = await sim.request("GET", `${UPLOADS}/files/${sha}`);
		expect(res.status).toBe(200);
		expect(sha256Of(new Uint8Array(await res.arrayBuffer()))).toBe(sha);
		const theirs = await other.request("GET", `${UPLOADS}/files/${sha}`);
		expect(theirs.status).toBe(404);
	});

	test("a plugin the exceptions have off goes to the disabled folder", async () => {
		const sim = await createSimServer(app);
		await upload("1.0", { serverIds: [sim.serverId] });
		await report(sim, "running");
		await ServerConfigModel.create({
			key: `server-${sim.serverId}`,
			kind: "server",
			name: "Exceptions",
			plugins: [{ name: "rocket", on: false }],
		});
		const [mine] = await manifest(sim);
		expect(mine?.files.map(({ path }) => path)).toContain(
			"plugins/disabled/rocket.smx"
		);
	});

	test("a plugin of a game mode loads on that mode's maps only", async () => {
		const sim = await createSimServer(app);
		const pack = await ServerConfigModel.create({
			key: `pack-${new mongoose.Types.ObjectId()}`,
			kind: "pack",
			matches: ["mge_*"],
			name: "MGE",
		});
		await ServerTemplateModel.create({
			name: "MGE servers",
			packIds: [pack._id],
			serverIds: [sim.serverId],
		});
		await upload("1.0", { packIds: [String(pack._id)] });
		const [mine] = await manifest(sim);
		expect(mine?.files.map(({ path }) => path)).toContain(
			"plugins/disabled/rocket.smx"
		);
		const on = async (map: string) => {
			const res = await sim.request("GET", `/configs/current?map=${map}`);
			expect(res.status).toBe(200);
			return ConfigsCurrentResponse.parse(await res.json()).plugins;
		};
		expect(await on("mge_training_v8")).toEqual([
			{ name: "disabled/rocket", on: true },
		]);
		expect(await on("cp_dustbowl")).toEqual([]);
	});
});

describe("the result", () => {
	test("loaded when the server reports it running after the map start", async () => {
		const sim = await createSimServer(app);
		const id = await upload("1.0", { serverIds: [sim.serverId] });
		expect((await readUpload(id)).servers[0]?.state).toBe("waiting");
		await report(sim, "running");
		await say(sim, id, 1);
		expect((await readUpload(id)).servers[0]).toMatchObject({
			runs: 1,
			state: "loaded",
		});
	});

	test("files without a plugin count as loaded after the map start", async () => {
		const sim = await createSimServer(app);
		const id = await saveUpload(
			{
				files: [
					{
						bytes: new TextEncoder().encode('"Games" {}'),
						name: "gamedata/rocket.txt",
					},
				],
				keep: true,
				seen: null,
				targets: { ...emptyTargets(), serverIds: [sim.serverId] },
			},
			noLog,
			anyServer
		);
		const [mine] = await manifest(sim);
		expect(mine?.files.map(({ path }) => path)).toEqual([
			"gamedata/rocket.txt",
		]);
		await report(sim, "running");
		await say(sim, id, 1);
		expect((await readUpload(id)).servers[0]).toMatchObject({
			runs: 1,
			state: "loaded",
		});
	});

	test("a version that fails goes back to the last good one, once in the log", async () => {
		const sim = await createSimServer(app);
		const targets = { serverIds: [sim.serverId] };
		const id = await upload("1.0", targets);
		await report(sim, "running");
		await say(sim, id, 1);
		await upload("2.0", targets, id);
		expect((await manifest(sim))[0]?.version).toBe(2);
		await report(sim, "failed");
		await say(sim, id, 2);
		await say(sim, id, 2);

		expect((await manifest(sim))[0]?.version).toBe(1);
		expect((await readUpload(id)).servers[0]).toMatchObject({
			state: "failed",
			wants: 1,
			wentBack: true,
		});
		const rows = await wentBackRows();
		expect(rows).toHaveLength(1);
		expect(rows[0]).toContain("Native Foo was not found");
		expect(rows[0]).toContain("went back to version 1");
	});

	test("a map or game mode that has the plugin off never makes it fail", async () => {
		const sim = await createSimServer(app);
		const off = [{ name: "rocket", on: false }];
		const pack = await ServerConfigModel.create({
			key: `pack-${new mongoose.Types.ObjectId()}`,
			kind: "pack",
			matches: ["cp_*"],
			name: "Control points",
			plugins: off,
		});
		await ServerTemplateModel.create({
			name: "Mixed",
			packIds: [pack._id],
			serverIds: [sim.serverId],
		});
		const id = await upload("1.0", { serverIds: [sim.serverId] });
		const quiet = async () => {
			await report(sim, "running", "nextmap.smx");
			await say(sim, id, 1);
			expect((await manifest(sim))[0]?.version).toBe(1);
			expect(await wentBackRows()).toEqual([]);
		};
		await quiet();
		await ServerConfigModel.updateOne(
			{ _id: pack._id },
			{
				maps: [{ map: "cp_dustbowl", plugins: off, settings: [] }],
				plugins: [],
			}
		);
		await quiet();
		// On again for this map: now a report without it is a failure.
		await ServerConfigModel.updateOne({ _id: pack._id }, { maps: [] });
		await report(sim, "running", "nextmap.smx");
		await say(sim, id, 1);
		expect(await wentBackRows()).toHaveLength(1);
	});

	test.each(["all", "server"] as const)(
		"a plugin the list for %s turns on again says nothing before the next map",
		async (kind) => {
			const sim = await createSimServer(app);
			const key = kind === "all" ? "all" : `server-${sim.serverId}`;
			await ServerConfigModel.create({
				key,
				kind,
				plugins: [{ name: "rocket", on: false }],
			});
			const id = await upload("1.0", { serverIds: [sim.serverId] });
			await report(sim, "running", "nextmap.smx");
			await say(sim, id, 1);
			expect(await wentBackRows()).toEqual([]);
			await ServerConfigModel.updateOne({ key }, { plugins: [] });
			await say(sim, id, 1);
			expect(await wentBackRows()).toEqual([]);
			// The next map start should have loaded it.
			await report(sim, "running", "nextmap.smx");
			await say(sim, id, 1);
			expect(await wentBackRows()).toHaveLength(1);
		}
	);

	test("a game mode added during its map says nothing before the next map", async () => {
		const sim = await createSimServer(app);
		const packs = await Promise.all(
			["mge", "cp"].map((mode) =>
				ServerConfigModel.create({
					key: `pack-${new mongoose.Types.ObjectId()}`,
					kind: "pack",
					matches: [`${mode}_*`],
					name: mode,
				})
			)
		);
		const packIds = packs.map(({ _id }) => String(_id));
		await ServerTemplateModel.create({
			name: "Mixed",
			packIds,
			serverIds: [sim.serverId],
		});
		const id = await upload("1.0", { packIds: packIds.slice(0, 1) });
		await report(sim, "running", "nextmap.smx");
		await say(sim, id, 1);
		const { revision } = await readUpload(id);
		const targets = { ...emptyTargets(), packIds };
		await setTargets(id, { revision, targets }, noLog, anyServer);
		await say(sim, id, 1);
		expect(await wentBackRows()).toEqual([]);
		expect((await manifest(sim))[0]?.version).toBe(1);
		// The next map start should have loaded it.
		await report(sim, "running", "nextmap.smx");
		await say(sim, id, 1);
		expect(await wentBackRows()).toHaveLength(1);
	});

	test("a place that is gone falls out of the next save", async () => {
		const gone = await createSimServer(app);
		const kept = await createSimServer(app);
		const packId = new mongoose.Types.ObjectId();
		const key = `pack-${packId}`;
		await ServerConfigModel.create({
			_id: packId,
			key,
			kind: "pack",
			matches: ["cp_*"],
			name: "Control points",
		});
		const serverIds = [gone.serverId, kept.serverId];
		const id = await upload("1.0", { packIds: [String(packId)], serverIds });
		await deletePack(key, noLog);
		const stored = () => PluginUploadModel.findById(id).lean();
		expect((await stored())?.packIds).toEqual([]);

		await GameServerModel.deleteOne({ _id: gone.serverId });
		const save = async (ids: string[]) =>
			setTargets(
				id,
				{
					revision: (await readUpload(id)).revision,
					targets: { packIds: [], serverIds: ids, templateIds: [] },
				},
				noLog,
				anyServer
			);
		await save(serverIds);
		expect((await stored())?.serverIds.map(String)).toEqual([kept.serverId]);
		// One it never had is still a mistake.
		await expect(save([String(new mongoose.Types.ObjectId())])).rejects.toThrow(
			"no longer exists"
		);
	});

	test("a first version that fails is taken off", async () => {
		const sim = await createSimServer(app);
		const id = await upload("1.0", { serverIds: [sim.serverId] });
		await report(sim, "failed");
		await say(sim, id, 1);
		expect(await manifest(sim)).toEqual([]);
		expect((await readUpload(id)).servers[0]).toMatchObject({
			state: "failed",
			wants: null,
			wentBack: false,
		});
	});

	test("a server that no longer has it leaves the page once its files are gone", async () => {
		const sim = await createSimServer(app);
		const id = await upload("1.0", { serverIds: [sim.serverId] });
		await report(sim, "running");
		await say(sim, id, 1);
		await upload("2.0", {}, id);
		expect((await readUpload(id)).servers[0]?.state).toBe("removing");
		await say(sim, id, null);
		expect((await readUpload(id)).servers).toEqual([]);
		expect(await PluginUploadServerModel.countDocuments({})).toBe(0);
	});
});

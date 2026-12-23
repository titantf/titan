// Map changes in the other servers' chat (titantf/titan#1513): both lines of a
// change reach the other servers once and never the server itself; restarts,
// reloads, empty servers and quick second changes stay quiet.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	ChatMapLineModel,
	ChatMessageModel,
	FeatureFlagModel,
	GameServerModel,
	mongoose,
	RateLimitModel,
	ServerLiveModel,
} from "@hype/db";

import type { App } from "../../../app";
import { AWAY_MS, mapLineText, readableMap } from "../../chat/map-lines";
import { clearFlagsCache, setFlag } from "../../core/flags";
import { createSimServer, type SimServer } from "../testing/sim";
import { getJson, resetPlayersChat, setupPlayersChat } from "./testing";

let app: App;

beforeAll(async () => {
	app = await setupPlayersChat();
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	await Promise.all([
		FeatureFlagModel.deleteMany({}),
		RateLimitModel.deleteMany({}),
	]);
	clearFlagsCache();
});

const nowS = () => Math.floor(Date.now() / 1000);

/** The server's map runs, `ago` seconds ago. */
async function start(sim: SimServer, map: string, ago: number) {
	sim.emit(
		"server.map",
		null,
		{ hostname: "Titan.TF | One", map },
		{ occurredAt: nowS() - ago }
	);
	await sim.flush();
}

/** The server leaves its map for `map`, `ago` seconds ago. */
async function change(sim: SimServer, map: string, ago: number, humans = 5) {
	sim.emit(
		"server.changing",
		null,
		{ humans, map },
		{ immediate: true, occurredAt: nowS() - ago }
	);
	await sim.flush();
}

/** The shown lines, oldest first. */
async function shown(): Promise<string[]> {
	const rows = await ChatMapLineModel.find({ shown: true })
		.sort({ _id: 1 })
		.lean<{ map: string; phase: "changing" | "started" }[]>();
	return rows.map(mapLineText);
}

interface Page {
	items: {
		message: string;
		name: string;
		serverName: string;
		styled: string;
	}[];
	nextCursor: string;
}

const listen = async (sim: SimServer, after?: string, wait = 0) =>
	(
		await getJson<Page>(
			sim,
			`/chat/messages${after ? `?after=${after}&wait=${wait}` : ""}`
		)
	).body;

describe("map changes in cross-server chat (#1513)", () => {
	test("map names read like names", () => {
		expect(readableMap("pl_upward")).toBe("Upward");
		expect(readableMap("workshop/cp_snow_day.ugc123456")).toBe("Snow Day");
		expect(readableMap("workshop/123456")).toBe("");
		expect(mapLineText({ map: "pl_upward", phase: "changing" })).toBe(
			"is changing to Upward"
		);
		expect(mapLineText({ map: "pl_upward", phase: "started" })).toBe(
			"is now on Upward"
		);
	});

	test("another server gets both lines once, the server itself none", async () => {
		const one = await createSimServer(app, {
			name: "Titan.TF [EU] | Machine Attacks",
		});
		await GameServerModel.updateOne(
			{ _id: one.serverId },
			{ $set: { region: "EU" } }
		);
		const two = await createSimServer(app, { name: "Titan.TF | Two" });
		await start(one, "cp_badlands", 60);
		const [startOne, startTwo] = await Promise.all([listen(one), listen(two)]);

		await change(one, "pl_upward", 3);
		const first = await listen(two, startTwo.nextCursor, 5);
		expect(first.items).toHaveLength(1);
		expect(first.items[0]).toMatchObject({
			message: "is changing to Upward",
			name: "",
			serverName: "EU - Machine Attacks",
			styled: "\u0007FFFFFFis changing to Upward",
		});

		await start(one, "pl_upward", 0);
		const second = await listen(two, first.nextCursor, 5);
		expect(second.items.map((x) => x.message)).toEqual(["is now on Upward"]);
		expect((await listen(two, second.nextCursor, 1)).items).toEqual([]);
		expect((await listen(one, startOne.nextCursor, 1)).items).toEqual([]);
		// Not chat messages: stats, contracts and moderation never see them.
		expect(await ChatMessageModel.countDocuments({})).toBe(0);
	});

	test("an empty server, a late report and the flag off say nothing", async () => {
		const sim = await createSimServer(app, { name: "Titan.TF | One" });
		await start(sim, "cp_badlands", 170);
		await change(sim, "pl_upward", 10, 0);
		await start(sim, "pl_upward", 5);
		expect(await shown()).toEqual([]);

		const late = await createSimServer(app, { name: "Titan.TF | Two" });
		await start(late, "cp_badlands", 170);
		await change(late, "pl_upward", 40);
		expect(await shown()).toEqual([]);
		await start(late, "pl_upward", 5);
		expect(await shown()).toEqual(["is now on Upward"]);

		const off = await createSimServer(app, { name: "Titan.TF | Three" });
		await start(off, "cp_badlands", 170);
		await setFlag("crossServerChat", false, new mongoose.Types.ObjectId());
		await change(off, "pl_upward", 5);
		await start(off, "pl_upward", 0);
		expect(await shown()).toEqual(["is now on Upward"]);
	});

	test("a restart is told only on another map or after a long absence", async () => {
		const sim = await createSimServer(app, { name: "Titan.TF | One" });
		await start(sim, "cp_badlands", 170);
		await start(sim, "cp_badlands", 100);
		expect(await shown()).toEqual([]);
		await start(sim, "pl_upward", 50);
		expect(await shown()).toEqual(["is now on Upward"]);

		const away = await createSimServer(app, { name: "Titan.TF | Two" });
		await start(away, "cp_badlands", 170);
		await ServerLiveModel.updateOne(
			{ serverId: away.serverId },
			{
				$set: {
					downSince: new Date(Date.now() - AWAY_MS - 60_000),
					online: false,
					since: new Date(Date.now() - AWAY_MS - 60_000),
				},
			}
		);
		await start(away, "cp_badlands", 0);
		expect(await shown()).toEqual(["is now on Upward", "is now on Badlands"]);
	});

	test("a second change right after the first one stays quiet", async () => {
		const sim = await createSimServer(app, { name: "Titan.TF | One" });
		await start(sim, "cp_badlands", 60);
		await change(sim, "pl_upward", 12);
		await start(sim, "pl_upward", 8);
		await change(sim, "ctf_2fort", 4);
		await start(sim, "ctf_2fort", 0);
		// The running map again: not a change at all.
		await change(sim, "ctf_2fort", 0);
		expect(await shown()).toEqual([
			"is changing to Upward",
			"is now on Upward",
		]);
	});
});

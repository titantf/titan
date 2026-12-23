// GET /api/game/v1/maps/pool: a server reads its own pool with its own key,
// and the admin panel sees when it did.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { HELD_MAPS } from "@hype/contracts/held-maps";
import {
	GameServerModel,
	MapPoolModel,
	MapPoolServerModel,
	mongoose,
} from "@hype/db";
import { MapPoolResponse } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../../game/testing/setup";
import { createSimServer } from "../../game/testing/sim";
import { listPools } from "../map-pools";
import { cycleMaps, poolForServer } from "./game-read";

let app: App;
const PATH = "/maps/pool";

beforeAll(async () => {
	app = await setupGameTests();
}, 120_000);

beforeEach(clearGameDb);

const createPool = (name: string) =>
	MapPoolModel.create({
		maps: [
			{ map: "mvm_alps", offMissions: ["mvm_alps_int_siege_of_the_week"] },
			{ map: "cp_dustbowl", offMissions: [] },
		],
		name,
	});

describe("cycleMaps", () => {
	test("every map once, or only the maps without a group next to vote groups", () => {
		expect(
			cycleMaps([
				{ group: "", map: "mvm_alps" },
				{ group: "", map: "mvm_decoy" },
			])
		).toEqual(["mvm_alps", "mvm_decoy"]);
		expect(
			cycleMaps([
				{ group: "KOTH", map: "koth_harvest" },
				{ group: "CP", map: "cp_dustbowl" },
				{ group: "KOTH", map: "cp_dustbowl" },
			])
		).toEqual(["koth_harvest", "cp_dustbowl"]);
		expect(
			cycleMaps([
				{ group: "KOTH", map: "koth_harvest" },
				{ group: "", map: "cp_orange" },
				{ group: "CP", map: "cp_dustbowl" },
				{ group: null, map: "cp_orange_plaza" },
			])
		).toEqual(["cp_orange", "cp_orange_plaza"]);
	});
});

describe("GET /maps/pool", () => {
	test("needs a server key", async () => {
		const res = await app.request(`/api/game/v1${PATH}`);
		expect(res.status).toBe(401);
	});

	test("null until a pool is assigned, then only the server's own pool", async () => {
		const sim = await createSimServer(app);
		const other = await createSimServer(app);
		expect(await (await sim.request("GET", PATH)).json()).toEqual({
			pool: null,
			template: null,
		});
		expect(await MapPoolServerModel.countDocuments({})).toBe(0);

		const pool = await createPool("MvM");
		await MapPoolServerModel.create({
			poolId: pool._id,
			serverId: sim.serverId,
		});
		const res = await sim.request("GET", PATH);
		expect(res.status).toBe(200);
		expect(MapPoolResponse.parse(await res.json())).toEqual({
			pool: {
				entries: [
					{
						group: null,
						map: "mvm_alps",
						offMissions: ["mvm_alps_int_siege_of_the_week"],
					},
					{ group: null, map: "cp_dustbowl", offMissions: [] },
				],
				id: String(pool._id),
				maps: ["mvm_alps", "cp_dustbowl"],
				name: "MvM",
				offMissions: ["mvm_alps_int_siege_of_the_week"],
				revision: 1,
			},
			template: null,
		});
		const again = await sim.request("GET", PATH, undefined, {
			"if-none-match": res.headers.get("etag") ?? "",
		});
		expect(again.status).toBe(304);
		expect(await (await other.request("GET", PATH)).json()).toEqual({
			pool: null,
			template: null,
		});
	});

	test("a map on hold stays in the pool, but no server gets it", async () => {
		const server = await GameServerModel.create({
			address: "203.0.113.8:27015",
			region: "SEA",
		});
		const pool = await createPool("MvM");
		await MapPoolServerModel.create({ poolId: pool._id, serverId: server._id });
		const held = { map: "mvm_alps", reason: "it crashes the server" };
		HELD_MAPS.push(held);
		try {
			expect((await poolForServer(server._id)).pool).toMatchObject({
				entries: [{ group: null, map: "cp_dustbowl", offMissions: [] }],
				maps: ["cp_dustbowl"],
				offMissions: [],
			});
		} finally {
			HELD_MAPS.splice(HELD_MAPS.indexOf(held), 1);
		}
		const lifted = await poolForServer(server._id);
		expect(lifted.pool?.maps).toEqual(["mvm_alps", "cp_dustbowl"]);
	});

	test("the admin panel sees which version a server got, and when", async () => {
		const server = await GameServerModel.create({
			address: "203.0.113.9:27015",
			region: "SEA",
		});
		const pool = await createPool("MvM");
		await MapPoolServerModel.create({ poolId: pool._id, serverId: server._id });
		const start = new Date("2026-01-01T00:00:00Z");
		const shown = async () => {
			const [row] = (await listPools()).servers;
			return [row?.readAt, row?.readRevision];
		};
		expect(await shown()).toEqual([null, null]);
		await poolForServer(server._id, start);
		expect(await shown()).toEqual([start.toISOString(), 1]);

		// A read a minute later with nothing new is not written.
		await poolForServer(server._id, new Date(start.getTime() + 60_000));
		expect(await shown()).toEqual([start.toISOString(), 1]);
		const later = new Date(start.getTime() + 300_000);
		await poolForServer(server._id, later);
		expect(await shown()).toEqual([later.toISOString(), 1]);

		// A new version counts at once; another pool is not read yet.
		await MapPoolModel.updateOne({ _id: pool._id }, { $inc: { revision: 1 } });
		const next = new Date(later.getTime() + 1000);
		await poolForServer(server._id, next);
		expect(await shown()).toEqual([next.toISOString(), 2]);
		await MapPoolServerModel.updateOne(
			{ serverId: server._id },
			{ $set: { poolId: new mongoose.Types.ObjectId() } }
		);
		expect((await shown())[1]).toBeNull();
	});
});

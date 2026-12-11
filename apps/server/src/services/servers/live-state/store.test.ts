// Live documents against the real database: compare-and-set writes, the
// revision and publish hook, the A2S poller (fake query), retention of the
// old heartbeat collections.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	GameServerModel,
	HEARTBEAT_PLAYER_RETENTION_SECONDS,
	HEARTBEAT_RETENTION_SECONDS,
	HeartbeatPingModel,
	HeartbeatPlayerModel,
	mongoose,
	ServerLiveModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import type { A2SStatus } from "../a2s";
import type { StatusQuery } from "./poller";
import { pollServers } from "./poller";
import { onServerLiveChange } from "./publish";
import { liveRows } from "./read";
import { applyLiveChange, loadLive, updateLive } from "./store";
import { a2sInfo, seedLive } from "./testing";
import type { ServerLiveChange } from "./types";

const A = "76561198000000011";

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[
			GameServerModel,
			HeartbeatPingModel,
			HeartbeatPlayerModel,
			ServerLiveModel,
		].map((m) => m.syncIndexes())
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await Promise.all(
		["game_servers", "server_live"].map((name) =>
			mongoose.connection.collection(name).deleteMany({})
		)
	);
});

let n = 0;
const makeServer = () => {
	n += 1;
	return GameServerModel.create({ address: `10.9.0.${n}:27015` });
};

const join = (steamId: string) =>
	({
		action: "join",
		class: 0,
		kind: "player",
		name: "",
		score: 0,
		steamId,
		team: 2,
	}) as const;
const stamp = (seq: number) => ({
	at: new Date(),
	install: "inst",
	seq,
	source: "plugin" as const,
});

describe("writes", () => {
	test("one document per server; revision moves only on visible changes and is published", async () => {
		const server = await makeServer();
		const seen: ServerLiveChange[] = [];
		const off = onServerLiveChange((c) => seen.push(c));
		try {
			const first = await applyLiveChange(server._id, join(A), stamp(1));
			expect(first.visible).toBe(true);
			expect(first.doc.revision).toBe(1);
			// Telemetry only (a poll that changes nothing readers see).
			const poll = await updateLive(server._id, (d) => {
				d.a2s.polledAt = new Date();
				return d;
			});
			expect(poll.visible).toBe(false);
			expect(poll.doc.revision).toBe(1);
			expect(poll.doc.version).toBe(2);
		} finally {
			off();
		}
		expect(seen).toEqual([
			expect.objectContaining({ revision: 1, serverId: String(server._id) }),
		]);
		expect(await ServerLiveModel.countDocuments({ serverId: server._id })).toBe(
			1
		);
	});

	test("concurrent writers never lose an update (compare-and-set)", async () => {
		const server = await makeServer();
		const ids = Array.from({ length: 6 }, (_, i) => `7656119800000010${i}`);
		await Promise.all(
			ids.map((id, i) => applyLiveChange(server._id, join(id), stamp(i + 1)))
		);
		const doc = (await loadLive([server._id])).get(String(server._id));
		expect(doc?.playerList.map((p) => p.steamId).sort()).toEqual(ids);
		expect(doc?.revision).toBe(6);
	});

	test("a throwing subscriber never fails the write", async () => {
		const server = await makeServer();
		const off = onServerLiveChange(() => {
			throw new Error("boom");
		});
		try {
			const res = await applyLiveChange(server._id, join(A), stamp(1));
			expect(res.visible).toBe(true);
		} finally {
			off();
		}
	});
});

describe("A2S poller", () => {
	/** A fake network: per address, answer or stay silent. */
	function fakeQuery(
		answers: Map<string, boolean>,
		asked: Map<string, boolean>
	) {
		const query: StatusQuery = (address, options) => {
			asked.set(address, Boolean(options?.players));
			const ok = answers.get(address) ?? false;
			return Promise.resolve<A2SStatus>(
				ok
					? {
							info: a2sInfo({ map: "pl_upward", players: 3 }),
							ok: true,
							players: options?.players
								? [{ duration: 30, name: "Anon", score: 1 }]
								: null,
							rttMs: 21,
						}
					: { error: "A2S timeout", ok: false }
			);
		};
		return query;
	}

	test("one live and one dead server: offline after 3 missed polls, back online at once", async () => {
		const live = await makeServer();
		const dead = await makeServer();
		const answers = new Map([
			[live.address, true],
			[dead.address, true],
		]);
		const asked = new Map<string, boolean>();
		let t = Date.now();
		const now = () => new Date(t);
		const poll = () => pollServers({ now, query: fakeQuery(answers, asked) });

		expect(await poll()).toMatchObject({ offline: 0, online: 2, polled: 2 });
		answers.set(dead.address, false);
		for (const expected of [2, 2, 1]) {
			t += 15_000;
			// biome-ignore lint/performance/noAwaitInLoops: polls are sequential
			expect((await poll()).online).toBe(expected);
		}
		const rows = await liveRows(new Date(t));
		expect(rows.map((r) => String(r.serverId))).toEqual([String(live._id)]);
		const down = (await loadLive([dead._id])).get(String(dead._id));
		expect(down).toMatchObject({ misses: 3, online: false });
		expect(down?.a2s.error).toBe("A2S timeout");

		answers.set(dead.address, true);
		t += 15_000;
		expect(await poll()).toMatchObject({ offline: 0, online: 2 });
		const back = (await loadLive([dead._id])).get(String(dead._id));
		expect(back?.since?.getTime()).toBe(t);
		expect(back?.a2s.rttMs).toBe(21);
	});

	test("A2S_PLAYER only while the plugin has not listed the players recently", async () => {
		const withPlugin = await makeServer();
		const without = await makeServer();
		await seedLive(withPlugin._id, {
			playerList: [{ class: 1, sessionTime: 5, steamId: A, team: 2 }],
			players: 1,
		});
		const asked = new Map<string, boolean>();
		const answers = new Map([
			[withPlugin.address, true],
			[without.address, true],
		]);
		await pollServers({ query: fakeQuery(answers, asked) });
		expect(asked.get(withPlugin.address)).toBe(false);
		expect(asked.get(without.address)).toBe(true);
		const docs = await loadLive([withPlugin._id, without._id]);
		expect(
			docs.get(String(withPlugin._id))?.playerList.map((p) => p.steamId)
		).toEqual([A]);
		expect(docs.get(String(without._id))?.playerList).toMatchObject([
			{ name: "Anon", steamId: "" },
		]);
	});

	test("disabled servers are not polled", async () => {
		const off = await GameServerModel.create({
			address: "10.9.9.9:27015",
			enabled: false,
		});
		const asked = new Map<string, boolean>();
		await pollServers({ query: fakeQuery(new Map(), asked) });
		expect(asked.has(off.address)).toBe(false);
	});
});

describe("retention", () => {
	test("the old heartbeat collections clear themselves (TTL); live documents are unique per server", async () => {
		const ttl = async (
			model: typeof HeartbeatPingModel | typeof HeartbeatPlayerModel
		) =>
			(await model.collection.indexes()).find(
				(i) => i.expireAfterSeconds !== undefined
			)?.expireAfterSeconds;
		expect(await ttl(HeartbeatPingModel)).toBe(HEARTBEAT_RETENTION_SECONDS);
		expect(await ttl(HeartbeatPlayerModel)).toBe(
			HEARTBEAT_PLAYER_RETENTION_SECONDS
		);
		const unique = (await ServerLiveModel.collection.indexes()).find(
			(i) => i.key.serverId === 1
		);
		expect(unique?.unique).toBe(true);
	});
});

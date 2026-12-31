// Live server status through the real outbox pipeline: server.map,
// server.round, server.player and the server.heartbeat reconcile snapshot
// update the server's live document exactly once (duplicates, lost
// responses, out-of-order delivery), and the legacy POST /heartbeat still
// writes it.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	GameAlertModel,
	GameInstallModel,
	HeartbeatPingModel,
	ServerLiveModel,
	ServerStatModel,
} from "@hype/db";

import type { App } from "../../../app";
import { getServerViews } from "../../servers/live";
import { createSimServer, type SimServer } from "../testing/sim";
import {
	allResultsOf,
	OTHER,
	PLAYER,
	resetServerAdmin,
	resultOf,
	setupServerAdmin,
} from "./testing";

let app: App;

beforeAll(async () => {
	app = await setupServerAdmin();
}, 120_000);

beforeEach(async () => {
	await resetServerAdmin();
});

const liveOf = (sim: SimServer) =>
	ServerLiveModel.findOne({ serverId: sim.serverId }).lean();

const joinRow = (sim: SimServer, steamId: string, extra = {}) =>
	sim.emit("server.player", null, {
		action: "join",
		name: `P${steamId.slice(-2)}`,
		steamId,
		...extra,
	});

describe("status events", () => {
	test("map, round, wave, join, team/class change and leave update the live document", async () => {
		const sim = await createSimServer(app);
		sim.emit("server.map", null, {
			hostname: "Titan.TF | MvM",
			map: "mvm_coaltown",
			mission: "advanced",
			pluginVersion: "2.0.0",
			slots: 6,
			totalWaves: 5,
		});
		sim.emit("server.round", null, {
			currentWave: 1,
			status: "In Wave",
			totalWaves: 5,
		});
		joinRow(sim, PLAYER);
		joinRow(sim, OTHER);
		sim.emit("server.player", null, {
			action: "update",
			class: 5,
			name: "Medic",
			steamId: PLAYER,
			team: 2,
		});
		const flush = await sim.flush();
		expect(
			[...flush.results.values()].every((r) => r.status === "applied")
		).toBe(true);
		let live = await liveOf(sim);
		expect(live).toMatchObject({
			currentWave: 1,
			map: "mvm_coaltown",
			mission: "advanced",
			online: true,
			players: 2,
			pluginVersion: "2.0.0",
			slots: 6,
			status: "In Wave",
			totalWaves: 5,
		});
		expect(live?.playerList.find((p) => p.steamId === PLAYER)).toMatchObject({
			class: 5,
			name: "Medic",
			team: 2,
		});
		expect(live?.plugin.type).toBe("server.player");

		sim.emit("server.round", null, {
			currentWave: 2,
			status: "Setup",
			totalWaves: 5,
		});
		sim.emit("server.player", null, { action: "leave", steamId: OTHER });
		await sim.flush();
		live = await liveOf(sim);
		expect(live).toMatchObject({ currentWave: 2, players: 1, status: "Setup" });
		expect(live?.playerList.map((p) => p.steamId)).toEqual([PLAYER]);
	});

	test("AFK and back again; an older plugin sends no AFK state (#200)", async () => {
		const sim = await createSimServer(app);
		const update = (extra: { afk?: boolean }) =>
			sim.emit("server.player", null, {
				action: "update",
				class: 5,
				name: "Medic",
				steamId: PLAYER,
				team: 2,
				...extra,
			});
		const afk = async () => {
			const flush = await sim.flush();
			expect(
				[...flush.results.values()].every((r) => r.status === "applied")
			).toBe(true);
			return (await liveOf(sim))?.playerList[0]?.afk;
		};
		joinRow(sim, PLAYER);
		expect(await afk()).toBe(false);
		update({ afk: true });
		expect(await afk()).toBe(true);
		update({ afk: false });
		expect(await afk()).toBe(false);
		sim.emit("server.heartbeat", null, {
			map: "pl_upward",
			playerList: [{ afk: true, class: 3, steamId: PLAYER, team: 2 }],
			players: 1,
		});
		expect(await afk()).toBe(true);
		update({});
		expect(await afk()).toBe(false);
	});

	test("duplicates (lost response, resend, concurrent copies) apply once", async () => {
		const sim = await createSimServer(app);
		const row = joinRow(sim, PLAYER);
		await sim.flush({ dropResponse: true });
		const before = await liveOf(sim);
		expect(before?.revision).toBe(1);
		const again = await sim.flush({ concurrent: 3 });
		expect(
			allResultsOf(sim, again, row).every((r) => r.status === "duplicate")
		).toBe(true);
		const after = await liveOf(sim);
		expect(after?.revision).toBe(1);
		expect(after?.version).toBe(before?.version);
		expect(resultOf(sim, again, row).status).toBe("duplicate");
	});

	test("out of order: a leave delivered before its join leaves the player out", async () => {
		const sim = await createSimServer(app);
		const join = joinRow(sim, PLAYER);
		const leave = sim.emit("server.player", null, {
			action: "leave",
			steamId: PLAYER,
		});
		// The successor first (its predecessor is in flight), then the rest.
		await sim.flush({ only: (r) => r.seq === leave.seq });
		await sim.drain();
		expect(
			(await liveOf(sim))?.playerList.map((p) => p.steamId) ?? []
		).not.toContain(PLAYER);
		expect(join.seq).toBeLessThan(leave.seq);
	});

	test("the reconcile snapshot fixes a missed leave", async () => {
		const sim = await createSimServer(app);
		joinRow(sim, PLAYER);
		joinRow(sim, OTHER);
		await sim.flush();
		// OTHER's leave was lost (dead-lettered on the game server).
		sim.emit("server.heartbeat", null, {
			map: "pl_upward",
			playerList: [{ class: 3, sessionTime: 300, steamId: PLAYER, team: 2 }],
			players: 1,
			slots: 24,
		});
		await sim.flush();
		const live = await liveOf(sim);
		expect(live?.playerList.map((p) => p.steamId)).toEqual([PLAYER]);
		expect(live?.plugin.snapshotAt).not.toBeNull();
	});
});

describe("server.heartbeat (reconcile snapshot)", () => {
	test("reconciles the live document once and keeps sessions alive; stale replays only raise their server_stat slot", async () => {
		const sim = await createSimServer(app);
		sim.connect(PLAYER);
		await sim.flush();
		const row = sim.emit("server.heartbeat", null, {
			hostname: "Upward",
			map: "pl_upward",
			playerList: [{ class: 3, sessionTime: 120, steamId: PLAYER, team: 2 }],
			players: 1,
			slots: 24,
			status: "In Round",
		});
		await sim.flush({ dropResponse: true });
		const retry = await sim.flush();
		expect(resultOf(sim, retry, row)).toMatchObject({
			result: { players: 1, recorded: true },
			status: "duplicate",
		});
		const live = await liveOf(sim);
		expect(live).toMatchObject({ map: "pl_upward", players: 1, revision: 1 });
		expect(live?.playerList.map((p) => p.steamId)).toEqual([PLAYER]);
		// No row per beat any more.
		expect(
			await HeartbeatPingModel.countDocuments({ serverId: sim.serverId })
		).toBe(0);

		const fresh = await createSimServer(app);
		const stale = fresh.emit(
			"server.heartbeat",
			null,
			{ map: "pl_upward", players: 4 },
			{ occurredAt: fresh.now() - 300 }
		);
		const f = await fresh.flush();
		expect(resultOf(fresh, f, stale)).toMatchObject({
			result: { pingId: null, recorded: false },
			status: "applied",
		});
		// The count of that time corroborates the outage backlog (§5.4); the
		// live document (the present) is untouched.
		const sample = await ServerStatModel.findOne({
			serverId: fresh.serverId,
		}).lean();
		expect(sample).toMatchObject({ map: "pl_upward", players: 4 });
		expect(await liveOf(fresh)).toBeNull();
	});

	test("a score of millions (x1000 damage) refuses neither the snapshot nor the player's row (#6249)", async () => {
		const sim = await createSimServer(app);
		joinRow(sim, PLAYER, { score: 2_039_655 });
		sim.emit("server.heartbeat", null, {
			map: "mvm_mannworks",
			playerList: [{ class: 1, score: 2_039_655, steamId: PLAYER, team: 2 }],
			players: 1,
		});
		const flush = await sim.flush();
		expect([...flush.results.values()].map((r) => r.status)).toEqual([
			"applied",
			"applied",
		]);
		const live = await liveOf(sim);
		expect(live?.plugin.snapshotAt).not.toBeNull();
		expect(live?.playerList[0]?.score).toBe(2_039_655);
	});

	test("reports the outbox health and alerts on dead-lettered rows", async () => {
		// Regression (observability-game-api-unattributed-outbox-blind).
		const sim = await createSimServer(app);
		const outbox = {
			breaker: "degraded",
			deadLetter24h: 3,
			depth: 1200,
			oldestAgeS: 95,
		};
		sim.emit("server.heartbeat", null, { map: "pl_upward", outbox });
		await sim.flush();
		const install = await GameInstallModel.findOne({
			serverId: sim.serverId,
		}).lean();
		expect(install?.outbox).toMatchObject(outbox);
		const open = await GameAlertModel.find({
			kind: "outboxDrops",
			resolvedAt: null,
		}).lean();
		expect(open).toHaveLength(1);
		expect(open[0]?.installId).toBe(install?.installId);
		sim.emit("server.heartbeat", null, {
			map: "pl_upward",
			outbox: { ...outbox, deadLetter24h: 0, depth: 0 },
		});
		await sim.flush();
		expect(
			await GameAlertModel.countDocuments({
				kind: "outboxDrops",
				resolvedAt: null,
			})
		).toBe(0);
		// The live document never stores the outbox block.
		const live = await liveOf(sim);
		expect(live).not.toBeNull();
		expect((live as Record<string, unknown> | null)?.outbox).toBeUndefined();
	});

	test("the legacy POST /heartbeat (plugins already deployed) still writes the live document", async () => {
		const sim = await createSimServer(app);
		sim.connect(PLAYER);
		await sim.flush();
		const res = await sim.heartbeat();
		expect(res.status).toBe(200);
		const body = (await res.json()) as { pingId: string; players: number };
		const live = await liveOf(sim);
		expect(body).toEqual({ pingId: String(live?._id), players: 1 });
		expect(live).toMatchObject({ map: sim.map, players: 1, slots: 32 });
		const { views } = await getServerViews();
		const view = views.find((v) => v.serverId === sim.serverId);
		expect(view).toMatchObject({ live: true, revision: live?.revision });
		expect(view?.state).toMatchObject({ pingId: String(live?._id), slots: 32 });
		expect(view?.updatedAt).toBe(live?.updatedAt?.toISOString() ?? null);
	});
});

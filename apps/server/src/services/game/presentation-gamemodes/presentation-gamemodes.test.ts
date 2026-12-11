// presentation-gamemodes domain suite (ARCHITECTURE.md §14.1 "every domain"):
// every event type (applied, rejected paths, duplicate / lost-response /
// concurrent delivery), last-write-wins against website stamps, the XP
// reasons, the `cosmetics` / `plus` / `dodgeball` sections, the `dodgeball` /
// `seasonal` server sections and the read endpoints.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_presentation-gamemodes?replicaSet=rs0 \
//      bun test src/services/game/presentation-gamemodes
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	GameCosmeticsModel,
	GameSeasonalDailyModel,
	NovusMapModel,
	NovusMissionCompletionModel,
	NovusMissionModel,
	NovusSessionModel,
	NovusWaveModel,
	ProfileModel,
} from "@hype/db";
import type {
	DodgeballKillResult,
	DodgeballLeaderboardResponse,
	DodgeballRecordsResponse,
	EventResult,
	LwwResult,
} from "@hype/game-contract";
import {
	activeHolidays,
	CosmeticsSectionSchema,
	catalogue,
	DodgeballSectionSchema,
	dodgeballElo,
	LOST_TRAIL_PARTICLES,
	LOST_TRAIL_SPECIAL,
	PlusSectionSchema,
	RESPAWN_EFFECTS_FREE,
	RESPAWN_EFFECTS_PLUS,
	SEASONAL_BOSS_REWARDS_PER_DAY,
	SEASONAL_BOSS_XP,
	SKIN_MODELS_FREE,
	SKIN_MODELS_PLUS,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { createSimServer } from "../testing/sim";
import { resetDodgeballCaches } from "./dodgeball";
import { popfileSuffix } from "./mvm";

const A = "76561198000004321";
const B = "76561198000000001";
const C = "76561198000000002";
const D = "76561198000000003";

let app: App;

// Cold runs build indexes and replica-set transactions; keep each test well clear of 5 s.
setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([
		"NovusMap",
		"NovusMission",
		"NovusMissionCompletion",
		"NovusSession",
		"NovusWave",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	resetDodgeballCaches();
});

/* --------------------------------- helpers --------------------------------- */

/** Connect players, corroborate them with a heartbeat and apply the sessions. */
async function join(sim: SimServer, players: readonly string[]) {
	for (const p of players) {
		sim.connect(p, `Name ${p.slice(-2)}`);
	}
	await sim.heartbeat();
	await sim.drain();
}

async function givePlus(steamId: string, days = 30) {
	await ProfileModel.updateOne(
		{ steamId },
		{ $set: { plusUntil: new Date(Date.now() + days * 86_400_000) } }
	);
}

/** Emit one event, flush, and return its result. */
async function run(
	sim: SimServer,
	type: string,
	steamId: string | null,
	payload: Record<string, unknown>,
	flush: Parameters<SimServer["flush"]>[0] = {}
): Promise<EventResult> {
	const row = sim.emit(type, steamId, payload);
	const res = await sim.flush(flush);
	const r = res.results.get(sim.eventId(row.seq));
	if (!r) {
		throw new Error(`no result for ${type}`);
	}
	return r;
}

const ok = <T>(r: EventResult): T => {
	if (r.status !== "applied" && r.status !== "duplicate") {
		throw new Error(`${r.status} ${r.code ?? ""} ${r.message ?? ""}`);
	}
	return r.result as T;
};

const rejected = (r: EventResult, code: string) => {
	expect(r.status).toBe("rejected");
	expect(r.code).toBe(code);
};

async function section(sim: SimServer, steamId: string, name: string) {
	const snap = await sim.snapshot(steamId, { sections: [name] });
	expect(snap.status).toBe(200);
	const sections = (snap.body?.sections ?? {}) as Record<string, unknown>;
	return sections[name];
}

/* -------------------------------- cosmetics -------------------------------- */

describe("cosmetics.set", () => {
	test("free skin, body colour and respawn effect apply and show in the section", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		const [skin] = SKIN_MODELS_FREE;
		expect(
			ok<LwwResult>(
				await run(sim, "cosmetics.set", A, {
					class: "heavy",
					kind: "skin",
					value: skin,
				})
			)
		).toEqual({ applied: true, key: "skins.heavy" });
		ok(
			await run(sim, "cosmetics.set", A, {
				b: 3,
				g: 2,
				kind: "bodyColor",
				r: 1,
			})
		);
		ok(
			await run(sim, "cosmetics.set", A, {
				kind: "respawnEffect",
				value: RESPAWN_EFFECTS_FREE[1],
			})
		);
		const body = CosmeticsSectionSchema.parse(
			await section(sim, A, "cosmetics")
		);
		expect(body.skins.heavy).toBe(skin);
		expect(body.skins.scout).toBe("");
		expect(body.bodyColor).toEqual({ b: 3, g: 2, r: 1 });
		expect(body.respawnEffect).toBe(RESPAWN_EFFECTS_FREE[1]);
	});

	test("Titan+ skins, effects and Random need Titan+; unknown values and classes are rejected", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		rejected(
			await run(sim, "cosmetics.set", A, {
				class: "spy",
				kind: "skin",
				value: SKIN_MODELS_PLUS[0],
			}),
			"PLUS_REQUIRED"
		);
		rejected(
			await run(sim, "cosmetics.set", A, {
				kind: "respawnEffect",
				value: "Random",
			}),
			"PLUS_REQUIRED"
		);
		rejected(
			await run(sim, "cosmetics.set", A, {
				class: "spy",
				kind: "skin",
				value: "models/evil.mdl",
			}),
			"INVALID_VALUE"
		);
		rejected(
			await run(sim, "cosmetics.set", A, {
				class: "civilian",
				kind: "skin",
				value: "",
			}),
			"INVALID_PAYLOAD"
		);
		await givePlus(A);
		ok(
			await run(sim, "cosmetics.set", A, {
				class: "spy",
				kind: "skin",
				value: SKIN_MODELS_PLUS[0],
			})
		);
		ok(
			await run(sim, "cosmetics.set", A, {
				kind: "respawnEffect",
				value: RESPAWN_EFFECTS_PLUS[5],
			})
		);
		const body = CosmeticsSectionSchema.parse(
			await section(sim, A, "cosmetics")
		);
		expect(body.skins.spy).toBe(SKIN_MODELS_PLUS[0]);
		expect(body.respawnEffect).toBe(RESPAWN_EFFECTS_PLUS[5]);
	});

	test("last-write-wins: a newer website edit is not overwritten by a replayed game event", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		await GameCosmeticsModel.create({
			respawnEffect: RESPAWN_EFFECTS_FREE[2],
			steamId: A,
			updatedAt: { respawnEffect: new Date(Date.now() + 60_000) },
			userId: profile?.userId,
		});
		const r = ok<LwwResult>(
			await run(sim, "cosmetics.set", A, {
				kind: "respawnEffect",
				value: RESPAWN_EFFECTS_FREE[0],
			})
		);
		expect(r).toEqual({ applied: false, key: "respawnEffect" });
		const doc = await GameCosmeticsModel.findOne({ steamId: A }).lean();
		expect(doc?.respawnEffect).toBe(RESPAWN_EFFECTS_FREE[2]);
	});

	test("duplicate, lost-response and concurrent delivery apply once with the same result", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		const row = sim.emit("cosmetics.set", A, {
			b: 10,
			g: 20,
			kind: "bodyColor",
			r: 30,
		});
		const lost = await sim.flush({ dropResponse: true });
		expect(lost.responses[0]?.status).toBe(200);
		const conc = await sim.flush({ concurrent: 3 });
		const statuses = conc.responses
			.flatMap((res) => res.body?.results ?? [])
			.filter((r) => r.id === sim.eventId(row.seq))
			.map((r) => r.status);
		expect(statuses).toEqual(["duplicate", "duplicate", "duplicate"]);
		const again = await sim.postBatch(sim.batchBody([row]));
		expect(again.body?.results[0]?.status).toBe("duplicate");
		expect(again.body?.results[0]?.result).toEqual({
			applied: true,
			key: "bodyColor",
		});
		expect(await GameCosmeticsModel.countDocuments({ steamId: A })).toBe(1);
	});
});

/* ----------------------------------- plus ---------------------------------- */

describe("plus.set and plus.lostTrails.copy", () => {
	test("every field needs Titan+", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		rejected(
			await run(sim, "plus.set", A, { field: "tag", value: "Boss" }),
			"PLUS_REQUIRED"
		);
	});

	test("tag, colours, trail and target HUD colour land in the plus section", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		await givePlus(A);
		ok(
			await run(sim, "plus.set", A, {
				field: "tag",
				value: "  The\u0007 Boss  ",
			})
		);
		ok(await run(sim, "plus.set", A, { field: "tagColor", value: "#ff8800" }));
		ok(await run(sim, "plus.set", A, { field: "trailType", value: 2 }));
		ok(await run(sim, "plus.set", A, { field: "trailColor", value: "00ff00" }));
		const hud = ok<{ applied: string[] }>(
			await run(sim, "plus.set", A, { field: "hudColor", value: "abcdef" })
		);
		expect(hud.applied).toEqual(["targetHudColor"]);
		rejected(
			await run(sim, "plus.set", A, { field: "tagColor", value: "zzz" }),
			"INVALID_PAYLOAD"
		);
		rejected(
			await run(sim, "plus.set", A, { field: "trailType", value: 9 }),
			"INVALID_PAYLOAD"
		);
		const body = PlusSectionSchema.parse(await section(sim, A, "plus"));
		expect(body).toMatchObject({
			customTitle: "The Boss",
			customTitleColor: "FF8800",
			targetHudColor: "ABCDEF",
			trailColor: "00FF00",
			trailType: 2,
		});
		const settings = (await section(sim, A, "settings")) as Record<
			string,
			unknown
		>;
		expect(settings.targetHudColor).toBe("ABCDEF");
	});

	test("lost trails: one point, apply-to-all, special and allow-lists", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		await givePlus(A);
		ok(
			await run(sim, "plus.set", A, {
				field: "lostTrail",
				point: "all",
				value: LOST_TRAIL_PARTICLES[3],
			})
		);
		ok(
			await run(sim, "plus.set", A, {
				field: "lostTrail",
				point: "back",
				value: "Random",
			})
		);
		ok(
			await run(sim, "plus.set", A, {
				field: "lostTrail",
				point: "special",
				value: LOST_TRAIL_SPECIAL[0],
			})
		);
		rejected(
			await run(sim, "plus.set", A, {
				field: "lostTrail",
				point: "special",
				value: LOST_TRAIL_PARTICLES[0],
			}),
			"INVALID_VALUE"
		);
		rejected(
			await run(sim, "plus.set", A, {
				field: "lostTrail",
				point: "lFoot",
				value: "explosion_nuke",
			}),
			"INVALID_VALUE"
		);
		const body = PlusSectionSchema.parse(await section(sim, A, "plus"));
		expect(body.lostTrails).toEqual({
			back: "Random",
			lFoot: LOST_TRAIL_PARTICLES[3],
			lHand: LOST_TRAIL_PARTICLES[3],
			rFoot: LOST_TRAIL_PARTICLES[3],
			rHand: LOST_TRAIL_PARTICLES[3],
			special: LOST_TRAIL_SPECIAL[0],
		});
	});

	test("last-write-wins against Profile.plusUpdatedAt (website edit newer)", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		await givePlus(A);
		await ProfileModel.updateOne(
			{ steamId: A },
			{
				$set: {
					customTitle: "Website",
					"plusUpdatedAt.customTitle": new Date(Date.now() + 60_000),
				},
			}
		);
		const r = ok<{ applied: string[]; ignored: string[] }>(
			await run(sim, "plus.set", A, { field: "tag", value: "Game" })
		);
		expect(r).toEqual({ applied: [], ignored: ["customTitle"] });
		const p = await ProfileModel.findOne({ steamId: A }).lean();
		expect(p?.customTitle).toBe("Website");
	});

	test("copy takes the five particle points of a present player", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		await givePlus(A);
		await givePlus(B);
		ok(
			await run(sim, "plus.set", B, {
				field: "lostTrail",
				point: "all",
				value: LOST_TRAIL_PARTICLES[7],
			})
		);
		ok(
			await run(sim, "plus.set", A, {
				field: "lostTrail",
				point: "special",
				value: LOST_TRAIL_SPECIAL[1],
			})
		);
		const r = ok<{ lostTrails: Record<string, string> }>(
			await run(sim, "plus.lostTrails.copy", A, { fromSteamId: B })
		);
		expect(r.lostTrails.lFoot).toBe(LOST_TRAIL_PARTICLES[7]);
		expect(r.lostTrails.back).toBe(LOST_TRAIL_PARTICLES[7]);
		expect(r.lostTrails.special).toBe(LOST_TRAIL_SPECIAL[1]);
		rejected(
			await run(sim, "plus.lostTrails.copy", A, { fromSteamId: A }),
			"INVALID_TARGET"
		);
		rejected(
			await run(sim, "plus.lostTrails.copy", A, { fromSteamId: C }),
			"NOT_PRESENT"
		);
	});
});

/* -------------------------------- dodgeball -------------------------------- */

describe("dodgeball", () => {
	test("Elo: killer gains diff × 3, victim loses diff (clamped at 0), season high kept", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		const first = ok<DodgeballKillResult>(
			await run(sim, "dodgeball.kill", A, {
				startingPlayers: 4,
				victimSteamId: B,
			})
		);
		expect(first).toEqual({
			diff: 8,
			killer: { seasonHigh: 24, sr: 24 },
			victim: { sr: 0 },
		});
		const second = ok<DodgeballKillResult>(
			await run(sim, "dodgeball.kill", A, {
				startingPlayers: 6,
				victimSteamId: B,
			})
		);
		const expected = dodgeballElo(24, 0);
		expect(second.killer.sr).toBe(expected.killer);
		expect(second.diff).toBe(7);
		const body = DodgeballSectionSchema.parse(
			await section(sim, A, "dodgeball")
		);
		expect(body).toEqual({ seasonHigh: 45, sr: 45, topSpeed: 0 });
	});

	test("SR is clamped to 5000 and the season high never drops", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { "stats.shDodgeballS2": 5000, "stats.srDodgeballS2": 4999 } }
		);
		await ProfileModel.updateOne(
			{ steamId: B },
			{ $set: { "stats.srDodgeballS2": 4999 } }
		);
		const r = ok<DodgeballKillResult>(
			await run(sim, "dodgeball.kill", A, {
				startingPlayers: 8,
				victimSteamId: B,
			})
		);
		expect(r.killer.sr).toBe(5000);
		expect(r.killer.seasonHigh).toBe(5000);
		expect(r.victim.sr).toBe(4999 - r.diff);
	});

	test("rejects fewer than 4 starting players, suicides and absent victims", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		rejected(
			await run(sim, "dodgeball.kill", A, {
				startingPlayers: 3,
				victimSteamId: B,
			}),
			"NOT_ENOUGH_PLAYERS"
		);
		rejected(
			await run(sim, "dodgeball.kill", A, {
				startingPlayers: 4,
				victimSteamId: A,
			}),
			"INVALID_TARGET"
		);
		rejected(
			await run(sim, "dodgeball.kill", A, {
				startingPlayers: 4,
				victimSteamId: D,
			}),
			"NOT_PRESENT"
		);
	});

	test("duplicate and concurrent delivery of kills apply exactly once", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B, C]);
		sim.emit("dodgeball.kill", A, { startingPlayers: 4, victimSteamId: C });
		sim.emit("dodgeball.kill", B, { startingPlayers: 4, victimSteamId: C });
		await sim.flush({ concurrent: 3 });
		await sim.flush({ duplicate: true });
		await sim.drain();
		const docs = await ProfileModel.find(
			{ steamId: { $in: [A, B, C] } },
			{ stats: 1, steamId: 1 }
		).lean();
		const sr = Object.fromEntries(
			docs.map((d) => [d.steamId, d.stats?.srDodgeballS2 ?? 0])
		);
		// Both kills applied once each, in some order: C clamped at 0.
		expect(sr[A]).toBe(24);
		expect(sr[B]).toBe(24);
		expect(sr[C]).toBe(0);
	});

	test("speed keeps the personal best and reports world records; caps at 3000 mph", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		await ProfileModel.updateOne(
			{ steamId: B },
			{ $set: { "stats.speedDodgeballS2": 120 } }
		);
		expect(ok(await run(sim, "dodgeball.speed", A, { mph: 100 }))).toEqual({
			personalBest: 100,
			previousBest: 0,
			worldRecord: false,
		});
		expect(ok(await run(sim, "dodgeball.speed", A, { mph: 90 }))).toEqual({
			personalBest: 100,
			previousBest: 100,
			worldRecord: false,
		});
		expect(ok(await run(sim, "dodgeball.speed", A, { mph: 150 }))).toEqual({
			personalBest: 150,
			previousBest: 100,
			worldRecord: true,
		});
		rejected(
			await run(sim, "dodgeball.speed", A, { mph: 3001 }),
			"INVALID_PAYLOAD"
		);
		const body = DodgeballSectionSchema.parse(
			await section(sim, A, "dodgeball")
		);
		expect(body.topSpeed).toBe(150);
	});

	test("records, leaderboard and the bootstrap world record", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B, C]);
		await ProfileModel.updateOne(
			{ steamId: A },
			{
				$set: {
					"stats.shDodgeballS2": 900,
					"stats.speedDodgeballS2": 80,
					"stats.srDodgeball": 10,
					"stats.srDodgeballS2": 700,
				},
			}
		);
		await ProfileModel.updateOne(
			{ steamId: B },
			{
				$set: {
					"stats.shDodgeballS2": 500,
					"stats.speedDodgeballS2": 200,
					"stats.srDodgeballS2": 400,
				},
			}
		);
		const rec = (await (
			await sim.request("GET", "/dodgeball/records")
		).json()) as DodgeballRecordsResponse;
		expect(rec.worldRecord?.steamId).toBe(B);
		expect(rec.worldRecord?.mph).toBe(200);
		expect(rec.topSr?.steamId).toBe(A);

		const lb = async (q: string) =>
			(await (
				await sim.request("GET", `/dodgeball/leaderboard${q}`)
			).json()) as DodgeballLeaderboardResponse;
		const bySr = await lb("");
		expect(bySr.items.map((i) => i.steamId)).toEqual([A, B]);
		expect(bySr.items[0]).toMatchObject({ high: 900, rank: 1, sr: 700 });
		const bySpeed = await lb("?metric=speed");
		expect(bySpeed.items.map((i) => i.steamId)).toEqual([B, A]);
		const s1 = await lb("?season=1");
		expect(s1.items.map((i) => i.steamId)).toEqual([A]);
		const page2 = await lb("?page=1");
		expect(page2.items).toEqual([]);
		expect(
			(await sim.request("GET", "/dodgeball/leaderboard?metric=kills")).status
		).toBe(400);

		const boot = (await (await sim.request("GET", "/bootstrap")).json()) as {
			sections: { dodgeball: { worldRecord: { mph: number } | null } };
		};
		expect(boot.sections.dodgeball.worldRecord?.mph).toBe(200);
	});
});

/* ----------------------------------- mvm ----------------------------------- */

describe("mvm (Novus ingestion)", () => {
	const SESSION = "0f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b";

	const wave = (n: number, success: boolean, players: string[]) => ({
		durationSec: 180,
		endTick: 2000,
		map: "mvm_bigrock",
		players: players.map((steamId, i) => ({
			class: i + 1,
			damage: 1000 * (i + 1),
			kills: 10,
			steamId,
		})),
		popfile: "mvm_bigrock_advanced1",
		sessionKey: SESSION,
		startTick: 100,
		success,
		wave: n,
	});

	test("popfile suffix", () => {
		expect(popfileSuffix("mvm_bigrock", "mvm_bigrock")).toBe("");
		expect(popfileSuffix("mvm_bigrock", "mvm_bigrock_advanced1")).toBe(
			"advanced1"
		);
		expect(popfileSuffix("mvm_bigrock", "custom")).toBe("custom");
	});

	test("waves and the completion land in one session, mission resolved, exactly once", async () => {
		const map = await NovusMapModel.create({ name: "mvm_bigrock" });
		const mission = await NovusMissionModel.create({
			mapId: map._id,
			popfile: "advanced1",
			title: "Broken Parts",
		});
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		const row = sim.emit("mvm.wave", null, wave(1, false, [A, B]));
		await sim.flush({ dropResponse: true });
		const retried = await sim.flush();
		const r1 = retried.results.get(sim.eventId(row.seq));
		expect(r1?.status).toBe("duplicate");
		const w1 = ok<{ missionId: string; rows: number; sessionId: string }>(
			r1 as EventResult
		);
		expect(w1.rows).toBe(2);
		expect(w1.missionId).toBe(String(mission._id));
		ok(await run(sim, "mvm.wave", null, wave(1, true, [A, B])));
		const done = ok<{ rows: number; sessionId: string }>(
			await run(sim, "mvm.mission.complete", null, {
				durationSec: 1500,
				map: "mvm_bigrock",
				players: [A, B, A],
				popfile: "mvm_bigrock_advanced1",
				sessionKey: SESSION,
				waves: 7,
			})
		);
		expect(done.rows).toBe(2);
		expect(done.sessionId).toBe(w1.sessionId);
		expect(await NovusSessionModel.countDocuments({ code: SESSION })).toBe(1);
		expect(await NovusWaveModel.countDocuments({})).toBe(4);
		expect(
			await NovusWaveModel.countDocuments({ success: true, wave: 1 })
		).toBe(2);
		expect(await NovusMissionCompletionModel.countDocuments({})).toBe(2);
		const stored = await NovusWaveModel.findOne({ steamId: B, success: false })
			.lean()
			.exec();
		expect(stored).toMatchObject({
			class: 2,
			damage: 2000,
			kills: 10,
			time: 180,
		});
	});

	test("a lost response is retried without duplicate rows; absent players reject the wave", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		sim.emit("mvm.wave", null, wave(2, true, [A]));
		await sim.flush({ dropResponse: true });
		await sim.flush({ duplicate: true });
		expect(await NovusWaveModel.countDocuments({})).toBe(1);
		rejected(
			await run(sim, "mvm.wave", null, wave(3, true, [A, D])),
			"NOT_PRESENT"
		);
		rejected(
			await run(sim, "mvm.wave", null, { ...wave(3, true, [A]), wave: 0 }),
			"INVALID_PAYLOAD"
		);
	});
});

/* --------------------------------- seasonal -------------------------------- */

describe("seasonal", () => {
	test("XP reasons are declared with caps", () => {
		for (const reason of ["pageCollected", "escaped", "tribute"]) {
			const def = catalogue.xpReasons.get(reason);
			expect(def?.domain).toBe("presentation-gamemodes");
			expect(def?.capPerMinute).toBeGreaterThan(0);
		}
		// One award always fits the per-minute burst (no clamping of a single escape/page).
		expect(catalogue.xpReasons.get("escaped")?.capPerMinute).toBe(50_000);
		expect(catalogue.xpReasons.get("pageCollected")?.capPerMinute).toBe(40_000);
		expect(catalogue.xpReasons.get("tribute")?.capPerMinute).toBe(2000);
	});

	test("boss defeated: every participant gets the boss XP once (duplicate + concurrent)", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		sim.emit("seasonal.boss.defeated", null, {
			boss: "monoculus",
			participants: [A, B, B],
		});
		await sim.flush({ concurrent: 3 });
		await sim.flush({ duplicate: true });
		const docs = await ProfileModel.find(
			{ steamId: { $in: [A, B] } },
			{ score: 1, steamId: 1 }
		).lean();
		for (const d of docs) {
			expect(d.score).toBe(SEASONAL_BOSS_XP);
		}
		expect(
			await GameSeasonalDailyModel.countDocuments({ bossRewards: 1 })
		).toBe(2);
	});

	test("boss rewards are capped per player and day; absent participants reject", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		await GameSeasonalDailyModel.create({
			bossRewards: SEASONAL_BOSS_REWARDS_PER_DAY,
			day: new Date().toISOString().slice(0, 10),
			steamId: A,
			userId: profile?.userId,
		});
		const r = ok<{ capped: string[]; rewarded: string[] }>(
			await run(sim, "seasonal.boss.defeated", null, {
				boss: "merasmus",
				participants: [A, B],
			})
		);
		expect(r).toMatchObject({ capped: [A], rewarded: [B] });
		rejected(
			await run(sim, "seasonal.boss.defeated", null, {
				boss: "hhh",
				participants: [A, D],
			}),
			"NOT_PRESENT"
		);
	});

	test("community servers cannot emit the value-class boss event", async () => {
		const sim = await createSimServer(app, { trust: "community" });
		await join(sim, [A]);
		rejected(
			await run(sim, "seasonal.boss.defeated", null, {
				boss: "hhh",
				participants: [A],
			}),
			"FORBIDDEN_TYPE"
		);
		// Settings / progress classes stay allowed on community servers.
		ok(
			await run(sim, "cosmetics.set", A, {
				b: 1,
				g: 1,
				kind: "bodyColor",
				r: 1,
			})
		);
	});

	test("holiday calendar and the seasonal server section", async () => {
		expect(activeHolidays(new Date("2026-10-02T00:00:00Z"))).toMatchObject({
			christmas: false,
			halloween: true,
			halloweenPhase1: true,
		});
		expect(activeHolidays(new Date("2026-12-12T00:00:00Z"))).toMatchObject({
			christmas: true,
			christmasPhase1: false,
			christmasPhase2: true,
		});
		expect(activeHolidays(new Date("2027-01-03T00:00:00Z"))).toMatchObject({
			christmas: true,
			christmasPhase2: true,
			lunar: false,
		});
		expect(activeHolidays(new Date("2026-04-08T00:00:00Z"))).toMatchObject({
			aprilFools: true,
			rickMay: true,
		});
		const sim = await createSimServer(app);
		const boot = (await (await sim.request("GET", "/bootstrap")).json()) as {
			sections: {
				seasonal: { active: Record<string, boolean>; bossXp: number };
			};
		};
		expect(boot.sections.seasonal.bossXp).toBe(SEASONAL_BOSS_XP);
		expect(Object.keys(boot.sections.seasonal.active)).toHaveLength(11);
	});
});

/* --------------------------------- sections -------------------------------- */

describe("sections", () => {
	test("defaults parse, are deterministic (stable ETag) and public", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		const first = await sim.snapshot(A, {
			sections: ["cosmetics", "plus", "dodgeball"],
		});
		expect(first.status).toBe(200);
		const s = first.body?.sections as Record<string, unknown>;
		expect(CosmeticsSectionSchema.parse(s.cosmetics).bodyColor).toEqual({
			b: 255,
			g: 255,
			r: 255,
		});
		expect(PlusSectionSchema.parse(s.plus).trailType).toBe(0);
		expect(DodgeballSectionSchema.parse(s.dodgeball).sr).toBe(0);
		const again = await sim.snapshot(A, {
			etag: first.etag ?? "",
			sections: ["cosmetics", "plus", "dodgeball"],
		});
		expect(again.status).toBe(304);
		// Public sections are served for a player of another server too.
		const other = await createSimServer(app);
		expect((await other.snapshot(A, { sections: ["cosmetics"] })).status).toBe(
			200
		);
	});

	test("legacy junk is sanitised in the plus section", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		await ProfileModel.updateOne(
			{ steamId: A },
			{
				$set: {
					customTitleColor: "0xff00ff",
					"gameSettings.targetHudColor": "not-hex",
					trailColor: "#00ff00",
				},
			}
		);
		const body = PlusSectionSchema.parse(await section(sim, A, "plus"));
		expect(body.customTitleColor).toBe("FF00FF");
		expect(body.trailColor).toBe("00FF00");
		expect(body.targetHudColor).toBe("");
	});
});

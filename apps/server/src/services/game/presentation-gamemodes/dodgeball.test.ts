// Dodgeball: Elo, skill rating, speed records and the leaderboard.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { mongoose, ProfileModel } from "@hype/db";
import {
	type DodgeballKillResult,
	type DodgeballLeaderboardResponse,
	type DodgeballRecordsResponse,
	DodgeballSectionSchema,
	dodgeballElo,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import {
	dodgeballLeaderboard,
	dodgeballRecords,
	resetDodgeballCaches,
} from "./dodgeball";
import {
	A,
	B,
	C,
	D,
	join,
	ok,
	rejected,
	run,
	section,
} from "./presentation-gamemodes.fixtures";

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

	test("the start rating of players who never played is not ranked", async () => {
		// Two above the start rating, three back on exactly it, two under it and
		// two who never played.
		const ratings = [1900, 1700, 1600, 1600, 1600, 1592, 300, 1600, 1600];
		await ProfileModel.insertMany(
			ratings.map((sr, i) => ({
				name: `p${i}`,
				stats: { shDodgeballS2: i < 5 ? 2000 : 0, srDodgeballS2: sr },
				steamId: String(76_561_198_700_000_000n + BigInt(i)),
				userId: new mongoose.Types.ObjectId(),
			}))
		);
		const names = async (page: number) =>
			(await dodgeballLeaderboard({ metric: "sr", page, season: 2 })).items.map(
				(row) => `${row.rank} ${row.name}`
			);
		expect(await names(0)).toEqual([
			"1 p0",
			"2 p1",
			"3 p2",
			"4 p3",
			"5 p4",
			"6 p5",
		]);
		expect(await names(1)).toEqual(["7 p6"]);
		expect(await names(2)).toEqual([]);

		await ProfileModel.deleteMany({ name: { $nin: ["p6", "p7", "p8"] } });
		resetDodgeballCaches();
		expect(await names(0)).toEqual(["1 p6"]);
		expect((await dodgeballRecords()).topSr?.sr).toBe(300);
	});
});

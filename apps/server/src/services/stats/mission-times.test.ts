// bun test apps/server/src/services/stats/mission-times.test.ts
// The MvM mission times board (#1443): which completion rows count, a board
// per mission and difficulty, one best time per team, and indexed reads.
import { describe, expect, test } from "bun:test";
import { NovusMissionCompletionModel } from "@hype/db";

import { profiledReads, readsOn } from "../../testing/plan-checks";
import { clearCache } from "./cache";
import {
	bestPerTeam,
	MISSION_TIME_IDS,
	type MissionRun,
	missionOf,
	missionTimesBoard,
	missionTimesLive,
	toRun,
} from "./mission-times";
import {
	ago,
	makeProfile,
	ObjectId,
	setupStatsDatabase,
} from "./stats.fixtures";

setupStatsDatabase();

const EP2 = "mvm_ma_ep2_3_v4";
const EP8 = "mvm_ma_ep8_3_v4";
const DAY = 86_400_000;
const sid = (n: number) => String(76_561_198_600_000_000n + BigInt(n));

const run = (seconds: number, players: number[], daysAgo = 1): MissionRun => ({
	completedAt: new Date(Date.UTC(2026, 11, 20 - daysAgo)),
	players: players.map((n) => ({ steamId: sid(n) })),
	seconds,
});

/** One finished run, a row per player with the recorder's field names. */
async function saveRun({
	extra = {},
	map = EP2,
	players = [1, 2],
	popfile = `${map}_int_default`,
	seconds,
	unranked = "",
	waves = 1,
	wavesPlayed = {},
	x1000 = false,
}: {
	/** Fields of #1483, saved later. */
	extra?: Record<string, unknown>;
	map?: string;
	players?: number[];
	popfile?: string;
	seconds: number;
	/** `null`: a row older than the rules, without the field. */
	unranked?: string | null;
	waves?: number;
	/** Players of fewer waves than the run had. */
	wavesPlayed?: Record<number, number>;
	x1000?: boolean;
}) {
	const sessionId = new ObjectId();
	await NovusMissionCompletionModel.collection.insertMany(
		players.map((n) => ({
			completedAt: ago(DAY),
			fightTime: seconds,
			map,
			popfile,
			sessionId,
			steamId: sid(n),
			teamSize: players.length,
			time: seconds,
			waves,
			wavesPlayed: wavesPlayed[n] ?? waves,
			x1000,
			...(unranked === null ? {} : { unranked }),
			...extra,
		}))
	);
}

const board = (mission?: string, x1000?: boolean) =>
	missionTimesBoard({ mission, x1000 }, () => Promise.resolve());

describe("missions", () => {
	test("a map belongs to its own mission, whatever its version", () => {
		const own = (map: string) => missionOf(map, `${map}_nor_default`);
		expect(own("mvm_ma_ep1_3_v4")).toBe("ep1");
		expect(own("mvm_ma_ep10_3_v4")).toBe("ep10");
		expect(own("mvm_ma_ep10b_3_v3")).toBe("ep10b");
		expect(own("MVM_MA_EP12B1_3_v3")).toBe("ep12b1");
		expect(own("mvm_coaltown")).toBeNull();
	});

	test("another mission on an episode's map is not that episode", () => {
		expect(missionOf(EP2, `${EP2}_int_default`)).toBe("ep2");
		expect(missionOf(EP2, `${EP2}_exp_nightmare`)).toBeNull();
		expect(missionOf(EP2, "")).toBeNull();
	});

	test("every mission is on the list once", () => {
		expect(MISSION_TIME_IDS[0]).toBe("ep1");
		expect(new Set(MISSION_TIME_IDS).size).toBe(MISSION_TIME_IDS.length);
	});
});

describe("order", () => {
	test("each team once with its best time, faster first, then the earlier run", () => {
		const rows = bestPerTeam([
			run(300, [1, 2]),
			run(200, [1, 2]),
			run(200, [3], 5),
			run(250, [1]),
		]);
		expect(rows.map((r) => [r.seconds, r.players.length])).toEqual([
			[200, 1],
			[200, 2],
			[250, 1],
		]);
	});

	test("25 teams at most", () => {
		const teams = Array.from({ length: 30 }, (_, i) => run(100 + i, [i]));
		expect(bestPerTeam(teams)).toHaveLength(25);
	});

	test("a run lists each player once, lowest SteamID first", () => {
		const row = { completedAt: new Date(0), time: 300 };
		expect(
			toRun([
				{ ...row, steamId: sid(2), waves: 10, wavesPlayed: 7 },
				{ ...row, steamId: sid(1) },
				{ ...row, steamId: sid(2), waves: 10, wavesPlayed: 7 },
			])
		).toEqual({
			completedAt: new Date(0),
			players: [{ steamId: sid(1) }, { steamId: sid(2), wavesPlayed: 7 }],
			seconds: 300,
			waves: 10,
		});
	});
});

describe("board", () => {
	test("nobody has a time: the first mission, empty, and not live", async () => {
		const body = await board();
		expect(body.items).toEqual([]);
		expect(body.mission).toEqual({
			bestSeconds: null,
			id: "ep1",
			name: "Machine Attacks",
			x1000BestSeconds: null,
		});
		expect(body.missions).toHaveLength(MISSION_TIME_IDS.length);
		expect(body.x1000).toBe(false);
		expect(await missionTimesLive()).toBe(false);
	});

	test("the team, time and date of a run, on its own mission", async () => {
		await makeProfile({ name: "Ada", steamId: sid(1) });
		await saveRun({ seconds: 300 });
		const body = await board();
		expect(body.mission).toMatchObject({ bestSeconds: 300, id: "ep2" });
		const [row] = body.items;
		expect(row).toMatchObject({ rank: 1, seconds: 300, waves: 1 });
		expect(row?.players.map((p) => [p.steamId, p.player?.name])).toEqual([
			[sid(1), "Ada"],
			[sid(2), undefined],
		]);
		expect(Number.isNaN(Date.parse(row?.completedAt ?? ""))).toBe(false);
		expect(row).not.toHaveProperty("stars");
		expect(row).not.toHaveProperty("creditGrade");
		expect((await board("ep1")).items).toEqual([]);
		expect(await missionTimesLive()).toBe(true);
	});

	test("unranked runs and rows older than the rules never show", async () => {
		await saveRun({ seconds: 100, unranked: null });
		await Promise.all(
			["cheats", "skipped", "admin", "cash", "settings", "late"].map(
				(unranked, i) => saveRun({ seconds: 101 + i, unranked })
			)
		);
		await saveRun({ seconds: -1 });
		await saveRun({ seconds: 43_200 });
		await saveRun({ map: "mvm_coaltown", seconds: 110 });
		await saveRun({ popfile: `${EP2}_exp_nightmare`, seconds: 111 });
		expect(await missionTimesLive()).toBe(false);
		expect((await board("ep2")).items).toEqual([]);
		await saveRun({ seconds: 300 });
		clearCache();
		const { items, mission } = await board("ep2");
		expect(items.map((r) => r.seconds)).toEqual([300]);
		expect(mission.bestSeconds).toBe(300);
	});

	test("x1000 runs have a board of their own", async () => {
		await saveRun({ seconds: 300 });
		await saveRun({ seconds: 200, x1000: true });
		const normal = await board("ep2");
		expect(normal.x1000).toBe(false);
		expect(normal.items.map((r) => r.seconds)).toEqual([300]);
		expect(normal.mission).toMatchObject({
			bestSeconds: 300,
			x1000BestSeconds: 200,
		});
		const hard = await board("ep2", true);
		expect(hard.x1000).toBe(true);
		expect(hard.items.map((r) => r.seconds)).toEqual([200]);
	});

	test("x1000 opens by itself only on a mission with x1000 times alone", async () => {
		await saveRun({ map: EP8, seconds: 900, x1000: true });
		expect(await board()).toMatchObject({
			mission: { id: "ep8" },
			x1000: true,
		});
		expect(await board("ep8", false)).toMatchObject({
			items: [],
			x1000: false,
		});
		// Nobody finished ep2 at x1000: there is no such board to open.
		expect((await board("ep2", true)).x1000).toBe(false);
	});

	test("a player who joined midway stays on the team, with their waves", async () => {
		await saveRun({
			map: EP8,
			seconds: 1500,
			waves: 10,
			wavesPlayed: { 2: 7 },
		});
		const [row] = (await board("ep8")).items;
		expect(row?.waves).toBe(10);
		expect(row?.players.map((p) => [p.steamId, p.wavesPlayed])).toEqual([
			[sid(1), 10],
			[sid(2), 7],
		]);
	});

	test("stars and a credit grade show on a run saved with them", async () => {
		await saveRun({ extra: { creditGrade: "A+", stars: 3 }, seconds: 300 });
		expect((await board("ep2")).items[0]).toMatchObject({
			creditGrade: "A+",
			stars: 3,
		});
	});

	test("every read is served by the recorder's index on ranked runs", async () => {
		const { collection } = NovusMissionCompletionModel;
		await NovusMissionCompletionModel.createIndexes();
		const indexes = await collection.indexes();
		// The recorder's index comes with its fields: until the model has it,
		// this test stands in for it.
		if (!indexes.some((i) => i.partialFilterExpression?.unranked === "")) {
			await collection.createIndex(
				{ map: 1, popfile: 1, teamSize: 1, x1000: 1, time: 1 },
				{ partialFilterExpression: { unranked: "" } }
			);
		}
		await saveRun({ seconds: 300 });
		await saveRun({ map: "mvm_coaltown", seconds: 200 });
		await saveRun({ seconds: 200, unranked: "cheats" });
		const ops = await profiledReads(async () => {
			await board("ep2");
			await missionTimesLive();
		});
		const reads = readsOn(ops, "novus_mission_completions");
		expect(reads).toHaveLength(3);
		for (const op of reads) {
			expect(op.planSummary ?? "").toStartWith("IXSCAN");
			// The ranked run's two rows, never the others.
			expect(op.docsExamined ?? 0).toBeLessThanOrEqual(2);
		}
	});
});

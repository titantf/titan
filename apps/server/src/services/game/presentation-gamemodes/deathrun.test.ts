// Deathrun times (#4164): what a finished run answers and saves, the start and
// finish staff set, and what the plugin reads.
//   cd apps/server && bun test src/services/game/presentation-gamemodes/deathrun.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { DEATHRUN_GROUPS } from "@hype/contracts/deathrun";
import { GameDeathrunBestModel, GameDeathrunRunModel } from "@hype/db";
import {
	DEATHRUN_WEAPON_GROUPS,
	DeathrunArea,
	type DeathrunBoardResponse,
	type DeathrunMapResponse,
	type DeathrunOwnResponse,
	type DeathrunRunResult,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { setSiteRole } from "../server-admin/testing";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { DEATHRUN_AREAS } from "./deathrun-areas";
import {
	A,
	B,
	C,
	join,
	ok,
	rejected,
	run,
} from "./presentation-gamemodes.fixtures";

const MAP = "dr_woods_b5";

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([
		"GameDeathrunRun",
		"GameDeathrunBest",
		"GameDeathrunArea",
		"RoleGrant",
		"ServerLog",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const started = async (players: readonly string[] = [A, B, C]) => {
	const sim = await createSimServer(app);
	await join(sim, players);
	return sim;
};

const finish = (
	sim: SimServer,
	steamId: string,
	ms: number,
	more: Record<string, unknown> = {},
	flush?: Parameters<SimServer["flush"]>[0]
) =>
	run(
		sim,
		"deathrun.run",
		steamId,
		{ free: false, group: "x1000", map: MAP, ms, ...more },
		flush
	);

const read = async <T>(sim: SimServer, path: string): Promise<T> => {
	const res = await sim.request("GET", `/deathrun${path}`);
	expect(res.status).toBe(200);
	return (await res.json()) as T;
};

describe("a finished run", () => {
	test("the first one is the best of the player and of the map", async () => {
		const sim = await started();
		expect(ok<DeathrunRunResult>(await finish(sim, A, 60_000))).toEqual({
			best: 60_000,
			personalRecord: true,
			players: 1,
			previousBest: null,
			previousRecord: null,
			rank: 1,
			record: true,
		});
	});

	test("a slower one keeps the best, a faster one replaces it", async () => {
		const sim = await started();
		ok(await finish(sim, A, 60_000));
		expect(ok<DeathrunRunResult>(await finish(sim, A, 61_000))).toMatchObject({
			best: 60_000,
			personalRecord: false,
			previousBest: 60_000,
			record: false,
		});
		expect(ok<DeathrunRunResult>(await finish(sim, A, 59_500))).toMatchObject({
			best: 59_500,
			personalRecord: true,
			previousBest: 60_000,
			previousRecord: { ms: 60_000, name: "Name 21", steamId: A },
			record: true,
		});
		expect(await GameDeathrunRunModel.countDocuments({ steamId: A })).toBe(3);
		const best = await GameDeathrunBestModel.find({ steamId: A }).lean();
		expect(best.map(({ finishes, ms }) => [finishes, ms])).toEqual([
			[3, 59_500],
		]);
	});

	test("a tie is no new record, and shares the place", async () => {
		const sim = await started();
		ok(await finish(sim, A, 60_000));
		expect(ok<DeathrunRunResult>(await finish(sim, A, 60_000))).toMatchObject({
			personalRecord: false,
			record: false,
		});
		expect(ok<DeathrunRunResult>(await finish(sim, B, 60_000))).toMatchObject({
			personalRecord: true,
			players: 2,
			rank: 1,
			record: false,
		});
		expect(ok<DeathrunRunResult>(await finish(sim, C, 60_001))).toMatchObject({
			players: 3,
			rank: 3,
			record: false,
		});
		const { records } = await read<DeathrunMapResponse>(
			sim,
			`/map?map=${MAP}&group=x1000`
		);
		// The earlier of two equal times holds the record.
		expect(records.normal?.steamId).toBe(A);
	});

	test("sent twice it counts once", async () => {
		const sim = await started();
		ok(await finish(sim, A, 60_000, {}, { duplicate: true }));
		expect(await GameDeathrunRunModel.countDocuments()).toBe(1);
		const best = await GameDeathrunBestModel.findOne({ steamId: A }).lean();
		expect(best?.finishes).toBe(1);
	});

	test("each weapon group and the free runs have records of their own", async () => {
		const sim = await started();
		const boards = DEATHRUN_WEAPON_GROUPS.flatMap((group) => [
			{ free: false, group },
			{ free: true, group },
		]);
		let ms = 60_000;
		for (const board of boards) {
			// Slower than the ones before: a record only on a board of its own.
			ms += 1000;
			expect(
				// biome-ignore lint/performance/noAwaitInLoops: each time is slower than the one before it
				ok<DeathrunRunResult>(await finish(sim, A, ms, board))
			).toMatchObject({ best: ms, previousRecord: null, record: true });
		}
		expect(await GameDeathrunBestModel.countDocuments()).toBe(boards.length);
	});

	test("a map without a start and finish saves nothing", async () => {
		const sim = await started();
		rejected(await finish(sim, A, 60_000, { map: "dr_nowhere" }), "NO_AREAS");
		expect(await GameDeathrunRunModel.countDocuments()).toBe(0);
	});

	test("a time under a second or over an hour is refused", async () => {
		const sim = await started();
		for (const ms of [999, 3_600_001, 60_000.5]) {
			// biome-ignore lint/performance/noAwaitInLoops: one runner sends one time after the other
			expect((await finish(sim, A, ms)).status).toBe("rejected");
		}
		expect(await GameDeathrunRunModel.countDocuments()).toBe(0);
	});
});

describe("the start and finish of a map", () => {
	const area = [0, 0, 0, 100, 100, 100];
	const set = (
		sim: SimServer,
		steamId: string,
		which: "finish" | "start",
		value: number[] | null,
		map = "dr_nowhere"
	) => run(sim, "deathrun.area", steamId, { area: value, map, which });

	test("staff give a new map both, and then its times count", async () => {
		const sim = await started();
		await setSiteRole(B, "admin");
		expect(ok<object>(await set(sim, B, "start", area))).toEqual({
			finish: null,
			start: area,
		});
		rejected(await finish(sim, A, 60_000, { map: "dr_nowhere" }), "NO_AREAS");
		const end = [500, 0, 0, 600, 100, 100];
		expect(ok<object>(await set(sim, B, "finish", end))).toEqual({
			finish: end,
			start: area,
		});
		ok(await finish(sim, A, 60_000, { map: "dr_nowhere" }));
	});

	test("without one of their own a map has the first one again", async () => {
		const sim = await started();
		await setSiteRole(B, "admin");
		const first = DEATHRUN_AREAS[MAP];
		expect(ok<object>(await set(sim, B, "finish", area, MAP))).toEqual({
			finish: area,
			start: first?.start,
		});
		expect(ok<object>(await set(sim, B, "finish", null, MAP))).toEqual({
			finish: first?.finish,
			start: first?.start,
		});
	});

	test("a player may not set one", async () => {
		const sim = await started();
		rejected(await set(sim, A, "start", area), "FORBIDDEN");
	});

	test("the corners are in order and the box is not empty", () => {
		for (const wrong of [
			[100, 0, 0, 0, 100, 100],
			[0, 0, 0, 0, 100, 100],
			[0, 0, 0, 9000, 100, 100],
			[0, 0, 0, 100, 100],
		]) {
			expect(DeathrunArea.safeParse(wrong).success).toBe(false);
		}
	});

	test("every map that comes with them has both", () => {
		for (const [map, areas] of Object.entries(DEATHRUN_AREAS)) {
			expect(map).toBe(map.toLowerCase());
			expect(DeathrunArea.parse(areas?.start)).toHaveLength(6);
			expect(DeathrunArea.parse(areas?.finish)).toHaveLength(6);
		}
	});
});

describe("what the plugin reads", () => {
	test("the records of a map, the own best and the list", async () => {
		const sim = await started();
		ok(await finish(sim, A, 60_000));
		ok(await finish(sim, B, 58_000));
		ok(await finish(sim, C, 50_000, { free: true }));
		const query = `map=${MAP}&group=x1000`;

		const map = await read<DeathrunMapResponse>(sim, `/map?${query}`);
		expect(map).toMatchObject({
			...DEATHRUN_AREAS[MAP],
			map: MAP,
			records: {
				free: { ms: 50_000, steamId: C },
				normal: { ms: 58_000, name: "Name 01", steamId: B },
			},
		});
		expect(
			await read<DeathrunOwnResponse>(sim, `/own?${query}&steamId=${A}`)
		).toEqual({ free: null, normal: { ms: 60_000, rank: 2 } });

		const board = await read<DeathrunBoardResponse>(
			sim,
			`/board?${query}&free=0&steamId=${A}`
		);
		expect(board.items.map((row) => [row.rank, row.steamId])).toEqual([
			[1, B],
			[2, A],
		]);
		expect([board.own, board.players]).toEqual([{ ms: 60_000, rank: 2 }, 2]);
		const free = await read<DeathrunBoardResponse>(
			sim,
			`/board?${query}&free=1`
		);
		expect(free.items.map((row) => row.steamId)).toEqual([C]);
		expect(free.own).toBeNull();
	});

	test("a map without times or areas", async () => {
		const sim = await started();
		expect(
			await read<DeathrunMapResponse>(sim, "/map?map=dr_nowhere&group=normal")
		).toEqual({
			finish: null,
			map: "dr_nowhere",
			records: { free: null, normal: null },
			start: null,
		});
	});
});

test("the site names every weapon group the servers send", () => {
	expect(Object.keys(DEATHRUN_GROUPS).toSorted()).toEqual(
		[...DEATHRUN_WEAPON_GROUPS].toSorted()
	);
});

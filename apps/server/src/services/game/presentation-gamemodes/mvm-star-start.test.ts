// What star times start from while no server has read a mission's robots for the
// team (#7008): the list of an episode with objectives, whose clears of every team
// size count together, and the robots of another team size.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { NovusStarTimesModel } from "@hype/db";
import type { MvmStarTimesResponse } from "@hype/game-contract";

import type { App } from "../../../app";
import { clears, FIELD, LOAD, mvmServer, WAVES } from "../testing/mvm";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { updateStarTimes } from "./mvm-star-times";

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([
		"NovusMap",
		"NovusMission",
		"NovusMissionCompletion",
		"NovusSession",
		"NovusStarTimes",
		"NovusWave",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const server = () => mvmServer(app);

/** The slowest seconds for five stars; 0 without star times. */
const fiveStars = ({ times }: MvmStarTimesResponse) => times[0] ?? 0;

describe("a mission whose robots no server has read for this team", () => {
	const read = async (sim: SimServer, field: Record<string, unknown>) => {
		const res = await sim.request("POST", "/mvm/star-times", {
			...FIELD,
			...field,
		});
		expect(res.status).toBe(200);
		return (await res.json()) as MvmStarTimesResponse;
	};
	const episode = (name: string, teamSize: number) => ({
		map: `mvm_ma_${name}`,
		popfile: `mvm_ma_${name}_default`,
		teamSize,
	});

	test("an episode with objectives has the times of the list, for any team", async () => {
		const sim = await server();
		const four = await read(sim, episode("ep2_3_v4_int", 4));
		expect(four).toMatchObject({
			clears: 0,
			estimated: true,
			missionXpPercent: 100,
			times: [645, 735, 945, 1530],
			// The whole episode is one wave.
			waves: [[645, 735, 945, 1530]],
		});
		const alone = await read(sim, episode("ep2_3_v4_int", 1));
		const eight = await read(sim, episode("ep2_3_v4_int", 8));
		expect(alone.times[0]).toBeGreaterThan(645);
		expect(eight.times[0]).toBeLessThan(645);
		// It ends on a clock: nobody is faster.
		const clock = await read(sim, episode("ep9_3_v4_adv", 1));
		expect((await read(sim, episode("ep9_3_v4_adv", 8))).times).toEqual(
			clock.times
		);
	});

	test("a short episode still pays everything", async () => {
		const sim = await server();
		for (const name of ["ep3_3_v5_int", "ep12b2_3_v3_nor", "ep12b3_3_v3_nor"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one question after the other.
			const answer = await read(sim, episode(name, 8));
			expect(answer.times[0]).toBeLessThan(180);
			expect(answer.missionXpPercent).toBe(100);
		}
	});

	test("the clears of every team size of an episode count together", async () => {
		const sim = await server();
		const four = episode("ep2_3_v4_int", 4);
		const alone = episode("ep2_3_v4_int", 1);
		// From before they were counted together.
		await NovusStarTimesModel.create({
			...FIELD,
			...alone,
			clears: 5,
			day: "2026-01-01",
			times: [1, 2, 3, 4],
		});
		await clears([600, 600, 600, 600, 600], four);
		expect(await updateStarTimes()).toMatchObject({ missions: 1 });
		const half = await read(sim, four);
		expect(half).toMatchObject({ clears: 5, estimated: true });
		expect(half.times[0]).toBeGreaterThan(600);
		expect(half.times[0]).toBeLessThan(645);
		// One player needs a quarter more time, so this is the same pace.
		await clears([749, 749, 749, 749, 749], alone);
		await updateStarTimes(new Date(Date.UTC(2027, 5, 1)));
		const all = await read(sim, four);
		expect(all).toMatchObject({ clears: 10, estimated: false });
		expect(Math.abs(fiveStars(all) - 600)).toBeLessThan(3);
		const own = await read(sim, alone);
		expect(own).toMatchObject({ clears: 10, estimated: false });
		expect(Math.abs(fiveStars(own) - 749)).toBeLessThan(4);
		expect(
			await NovusStarTimesModel.find({ clears: { $gt: 0 } }).lean()
		).toMatchObject([{ clears: 10, teamSize: 0 }]);
	});

	test("the robots of another team size give the star times", async () => {
		const sim = await server();
		await read(sim, { load: LOAD, teamSize: 6 });
		const six = await read(sim, { teamSize: 6 });
		const one = await read(sim, { teamSize: 1 });
		expect(one).toMatchObject({ clears: 0, estimated: true });
		expect(one.waves).toHaveLength(WAVES);
		expect(fiveStars(one)).toBeGreaterThan(fiveStars(six));
		// With x1000 the health is not known before a server said it once.
		expect((await read(sim, { teamSize: 2, x1000: true })).times).toEqual([]);
	});
});

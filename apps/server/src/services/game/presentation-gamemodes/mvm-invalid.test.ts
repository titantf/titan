// MvM runs that do not count (#1831): saved with the reason and the wave, never a
// record, no XP, and the reason of the runs saved before the reasons.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { MISSION_INVALID_REASONS } from "@hype/contracts/mission-times";
import {
	NovusMissionCompletionModel,
	NovusStarTimesModel,
	NovusWaveModel,
} from "@hype/db";
import { MVM_INVALID_REASONS } from "@hype/game-contract";

import type { App } from "../../../app";
import {
	A,
	B,
	clears,
	complete,
	FIELD,
	known,
	mvmServer,
	playWaves,
	RUN,
	run,
	WAVES,
	xpOf,
} from "../testing/mvm";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { judged, nameInvalidRuns } from "./mvm-invalid";
import { updateStarTimes } from "./mvm-star-times";

/** The reasons an older plugin or page knows. */
const OLD_REASONS = /^(admin|cash|cheats|skipped)$/;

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

const invalidWave = (reason: string, wave = 1) => ({
	...RUN,
	durationSec: 10,
	invalid: { reason, wave },
	players: [{ class: 1, steamId: A }],
	sessionKey: "session-one",
	success: true,
	wave: 1,
});

describe("judged", () => {
	test("the pages have a text for every reason", () => {
		expect(Object.keys(MISSION_INVALID_REASONS).sort()).toEqual(
			[...MVM_INVALID_REASONS].sort()
		);
	});

	test("every reason is unranked, and remembers what the run was", () => {
		for (const reason of MVM_INVALID_REASONS) {
			expect(judged({ invalid: { reason, wave: 0 }, unranked: "" })).toEqual({
				invalid: reason,
				invalidWave: 0,
				unranked: expect.stringMatching(OLD_REASONS),
				validUnranked: "",
			});
		}
		expect(
			judged({ invalid: { reason: "god", wave: 3 }, unranked: "late" })
		).toMatchObject({ unranked: "late", validUnranked: "late" });
		// Another reason stays, also one that is a mark of its own.
		expect(
			judged({ invalid: { reason: "command", wave: 3 }, unranked: "settings" })
		).toMatchObject({ unranked: "admin", validUnranked: "settings" });
		expect(
			judged({ invalid: { reason: "command", wave: 3 }, unranked: "cheats" })
		).toMatchObject({ unranked: "admin", validUnranked: "cheats" });
		// The word a plugin adds for websites from before the reasons is none.
		expect(
			judged({ invalid: { reason: "god", wave: 3 }, unranked: "admin" })
		).toMatchObject({ invalid: "god", unranked: "admin", validUnranked: "" });
	});

	test("a normal and an unranked run stay as they are", () => {
		for (const unranked of ["", "cash", "late", "settings"] as const) {
			expect(judged({ unranked })).toEqual({ unranked });
		}
		expect(judged({})).toEqual({ unranked: undefined });
	});

	test("the words of older plugins", () => {
		expect(judged({ unranked: "admin" })).toMatchObject({
			invalid: "command",
			unranked: "admin",
		});
	});
});

describe("an invalid run", () => {
	test.each([...MVM_INVALID_REASONS])(
		"with %s is saved, and is no record",
		async (reason) => {
			const sim = await mvmServer(app);
			expect(await run(sim, "mvm.wave", invalidWave(reason))).toMatchObject({
				best: null,
				record: false,
			});
			expect(await NovusWaveModel.findOne({}).lean()).toMatchObject({
				invalid: reason,
				invalidWave: 1,
				time: 10,
				validUnranked: "",
			});
			// The next honest wave has nothing to beat.
			expect(
				await run(sim, "mvm.wave", {
					...invalidWave(reason),
					durationSec: 90,
					invalid: undefined,
					sessionKey: "session-two",
				})
			).toMatchObject({ best: null, record: true });
		}
	);

	test("a reason this server does not know yet is still invalid", async () => {
		const sim = await mvmServer(app);
		await run(sim, "mvm.wave", invalidWave("something-new"));
		expect(await NovusWaveModel.findOne({}).lean()).toMatchObject({
			invalid: "command",
			unranked: "admin",
		});
	});

	test("pays no XP and is not in the star times", async () => {
		const sim = await mvmServer(app);
		await known();
		const before = await xpOf(A);
		await playWaves(sim, "session-one");
		expect(
			await run(
				sim,
				"mvm.mission.complete",
				complete("session-one", { invalid: { reason: "cash", wave: 0 } })
			)
		).toMatchObject({ bonus: [], record: false });
		expect(await xpOf(A)).toBe(before);
		const rows = await NovusMissionCompletionModel.find({}).lean();
		expect(rows).toHaveLength(2);
		expect(rows[0]).toMatchObject({
			bonusXp: 0,
			invalid: "cash",
			invalidWave: 0,
			unranked: "cash",
		});
		expect(await updateStarTimes()).toEqual({ missions: 0, updated: 0 });
	});
});

test("a run that counts no more leaves the star times (#4034)", async () => {
	await clears([100]);
	await updateStarTimes();
	await NovusMissionCompletionModel.updateMany({}, { unranked: "admin" });
	await clears([900]); // another one in the same hour: still one clear
	expect(await updateStarTimes()).toEqual({ missions: 1, updated: 1 });
	expect(await NovusStarTimesModel.findOne(FIELD).lean()).toMatchObject({
		clears: 1,
		times: [900, 900, 900, 900],
	});
	await NovusMissionCompletionModel.updateMany({}, { unranked: "admin" });
	expect(await updateStarTimes()).toEqual({ missions: 0, updated: 1 });
	expect(await NovusStarTimesModel.findOne(FIELD).lean()).toMatchObject({
		clears: 0,
		times: [],
	});
	expect(await updateStarTimes()).toEqual({ missions: 0, updated: 0 });
});

test("runs saved before the reasons get theirs once", async () => {
	const row = (unranked: string, digit: string) => ({
		...FIELD,
		sessionId: digit.repeat(24),
		steamId: B,
		time: 540,
		unranked,
	});
	const rows = [
		row("", "1"),
		row("cheats", "2"),
		row("admin", "3"),
		row("cash", "4"),
	];
	await NovusMissionCompletionModel.insertMany(
		rows.map((r) => ({ ...r, completedAt: new Date(), waves: WAVES }))
	);
	await NovusWaveModel.insertMany(
		rows.map((r) => ({ ...r, playedAt: new Date(), success: true, wave: 1 }))
	);
	expect(await nameInvalidRuns()).toEqual({ invalid: 2 });
	expect(await nameInvalidRuns()).toEqual({ invalid: 0 });
	const reasons = [undefined, "cheats", "command", undefined];
	const runs = await NovusMissionCompletionModel.find({})
		.sort({ sessionId: 1 })
		.lean();
	expect(runs.map((r) => r.invalid)).toEqual(reasons);
	const waves = await NovusWaveModel.find({}).sort({ sessionId: 1 }).lean();
	expect(waves.map((w) => w.invalid)).toEqual(reasons);
});

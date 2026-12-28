// MvM runs that count again (#1982): what they missed is paid once, by the
// rules of a ranked run, and the runs that are invalid through us come back.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	DELETED,
	NovusMissionCompletionModel,
	NovusWaveModel,
	PostModel,
	ProfileModel,
	ServerLogModel,
} from "@hype/db";

import type { App } from "../../../app";
import { setRunValid } from "../../admin/mission-runs";
import {
	A,
	complete,
	known,
	mvmServer,
	playWaves,
	RUN,
	run,
	xpOf,
} from "../testing/mvm";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { restoreRuns } from "./mvm-wronged-runs";

const STAFF = { id: null, name: "Staff" };
const REASON = "A command of ours made it invalid.";
const INVALID = { invalid: { reason: "command", wave: 2 }, unranked: "admin" };
const HOUR_MS = 3_600_000;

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

/** Plays a mission to its end; the id of the run and the XP it paid A. */
async function finish(
	sim: SimServer,
	sessionKey: string,
	extra: Record<string, unknown> = {}
) {
	const before = await xpOf(A);
	await playWaves(sim, sessionKey);
	const result = await run(
		sim,
		"mvm.mission.complete",
		complete(sessionKey, extra)
	);
	const { sessionId } = result as unknown as { sessionId: string };
	return { id: sessionId, paid: (await xpOf(A)) - before };
}

const setValid = (id: string, valid: boolean) =>
	setRunValid(STAFF, id, { reason: REASON, valid });

const rowOfA = (sessionId: string) =>
	NovusMissionCompletionModel.findOne({ sessionId, steamId: A }).lean();

describe("a run that counts again", () => {
	test("pays what a ranked run pays, once", async () => {
		const sim = await mvmServer(app);
		await known();
		const ranked = await finish(sim, "session-one");
		// The first time on the mission pays 500 more, once a day.
		const bonus = ranked.paid - 500;
		expect(bonus).toBeGreaterThan(0);
		const { id, paid } = await finish(sim, "session-two", INVALID);
		expect(paid).toBe(0);
		const before = await xpOf(A);
		await setValid(id, true);
		expect((await xpOf(A)) - before).toBe(bonus);
		expect(await rowOfA(id)).toMatchObject({
			bonusXp: bonus,
			stars: 5,
			unranked: "",
		});
		await setValid(id, false);
		await setValid(id, true);
		expect((await xpOf(A)) - before).toBe(bonus);
	});

	test("pays nothing when it is unranked for another reason", async () => {
		const sim = await mvmServer(app);
		await known();
		const { id } = await finish(sim, "session-one", {
			...INVALID,
			unranked: "settings",
		});
		const before = await xpOf(A);
		await setValid(id, true);
		expect(await xpOf(A)).toBe(before);
		expect(await rowOfA(id)).toMatchObject({
			bonusXp: 0,
			unranked: "settings",
		});
	});
});

describe("the post about a first finish", () => {
	/** What the feed says A finished, by the ids of the missions. */
	const toldOfA = async () => {
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		const posts = await PostModel.find({
			authorId: profile?.userId,
			deleted: DELETED.visible,
			kind: "mission_done",
		}).lean<{ payload: { things: { id: string }[] } }[]>();
		return posts.flatMap(({ payload }) => payload.things.map(({ id }) => id));
	};

	test("goes with the run, and comes back with it", async () => {
		const sim = await mvmServer(app);
		const { id } = await finish(sim, "session-one");
		expect(await toldOfA()).toEqual([RUN.popfile]);
		await setValid(id, false);
		expect(await toldOfA()).toEqual([]);
		await setValid(id, true);
		expect(await toldOfA()).toEqual([RUN.popfile]);
	});

	test("stays while another run of the mission counts", async () => {
		const sim = await mvmServer(app);
		const { id } = await finish(sim, "session-one");
		await finish(sim, "session-two");
		await setValid(id, false);
		expect(await toldOfA()).toEqual([RUN.popfile]);
		await setValid(id, true);
		expect(await toldOfA()).toEqual([RUN.popfile]);
	});

	test("comes for a run that was invalid at its end, not for an unranked one", async () => {
		const sim = await mvmServer(app);
		const unranked = await finish(sim, "session-one", {
			...INVALID,
			unranked: "settings",
		});
		await setValid(unranked.id, true);
		expect(await toldOfA()).toEqual([]);
		const { id } = await finish(sim, "session-two", INVALID);
		expect(await toldOfA()).toEqual([]);
		await setValid(id, true);
		expect(await toldOfA()).toEqual([RUN.popfile]);
	});
});

describe("a run staff made valid in the game", () => {
	const wave = (n: number, extra: Record<string, unknown> = {}) => ({
		...RUN,
		durationSec: 100,
		players: [{ class: 1, steamId: A }],
		sessionKey: "session-one",
		success: true,
		wave: n,
		...extra,
	});
	const marks = async () =>
		(await NovusWaveModel.find({}).sort({ wave: 1 }).lean()).map((row) => [
			row.invalid ?? null,
			row.unranked,
		]);

	test("its earlier waves count again with the next wave", async () => {
		const sim = await mvmServer(app);
		await run(sim, "mvm.wave", wave(1));
		await run(sim, "mvm.wave", wave(2, INVALID));
		await run(sim, "mvm.wave", wave(3, { ...INVALID, unranked: "cash" }));
		// Another run stays as it is.
		await run(
			sim,
			"mvm.wave",
			wave(5, { ...INVALID, sessionKey: "session-two" })
		);
		await run(sim, "mvm.wave", wave(4));
		expect(await marks()).toEqual([
			[null, ""],
			[null, ""],
			[null, "cash"],
			[null, ""],
			["command", "admin"],
		]);
	});

	test("and with the end of the mission, which pays", async () => {
		const sim = await mvmServer(app);
		await known();
		const before = await xpOf(A);
		for (const n of [1, 2, 3, 4]) {
			// biome-ignore lint/performance/noAwaitInLoops: one wave after the other.
			await run(sim, "mvm.wave", wave(n, n > 1 ? INVALID : {}));
		}
		await run(sim, "mvm.mission.complete", complete("session-one"));
		expect(await marks()).toEqual(Array.from({ length: 4 }, () => [null, ""]));
		expect(await xpOf(A)).toBeGreaterThan(before);
	});

	test("a mark from the website stays", async () => {
		const sim = await mvmServer(app);
		await run(sim, "mvm.wave", wave(1));
		const row = await NovusWaveModel.findOne({}).lean();
		await setValid(String(row?.sessionId), false);
		await run(sim, "mvm.wave", wave(2));
		expect(await marks()).toEqual([
			["staff", "admin"],
			[null, ""],
		]);
	});
});

describe("runs that are invalid through us", () => {
	const restore = (id: string, now?: Date) =>
		restoreRuns(now, [{ id, reason: REASON }]);

	test("count again once they are finished, with a line in the staff log", async () => {
		const sim = await mvmServer(app);
		await known();
		const { id } = await finish(sim, "session-one", INVALID);
		expect(await restore(id)).toEqual({ restored: 1 });
		expect(await restore(id)).toEqual({ restored: 0 });
		expect((await rowOfA(id))?.invalid).toBeUndefined();
		const logs = await ServerLogModel.find({ message: { $regex: id } }).lean();
		expect(logs).toHaveLength(1);
		expect(logs[0]?.message).toContain(REASON);
	});

	test("without a finish they wait until an hour after the last wave", async () => {
		const sim = await mvmServer(app);
		await run(sim, "mvm.wave", {
			...RUN,
			...INVALID,
			durationSec: 100,
			players: [{ class: 1, steamId: A }],
			sessionKey: "session-one",
			success: true,
			wave: 2,
		});
		const wave = await NovusWaveModel.findOne({}).lean();
		const id = String(wave?.sessionId);
		const played = wave?.playedAt.getTime() ?? 0;
		expect(await restore(id, new Date(played + HOUR_MS / 2))).toEqual({
			restored: 0,
		});
		expect(await restore(id, new Date(played + 2 * HOUR_MS))).toEqual({
			restored: 1,
		});
		expect(await NovusWaveModel.findOne({}).lean()).toMatchObject({
			unranked: "",
		});
	});
});

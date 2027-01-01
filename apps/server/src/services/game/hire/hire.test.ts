// Player hire over the game API (#1758): offers, questions, the yes and the
// clock as the plugin titan-hire sends them, with repeats, lost answers and
// restarts. The money rules have their own tests in services/hire.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { HireJobModel } from "@hype/db";
import type { HireGameJob, HireServerState } from "@hype/game-contract";

import type { App } from "../../../app";
import {
	expectBalanced,
	gemsOf,
	qualify,
	type TestPlayer,
} from "../../hire/test-helpers";
import { clearGameDb, setupGameTests } from "../testing/setup";
import {
	createSimServer,
	type FlushOptions,
	type SimServer,
} from "../testing/sim";

setDefaultTimeout(30_000);

const HIRER = "76561198000001751";
const TARGET = "76561198000001752";

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["HireOffer", "HireJob", "HireSettings"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

interface Setup {
	hirer: TestPlayer;
	sim: SimServer;
	target: TestPlayer;
}

/** Two qualified players on one server; the hirer has 2,000 gems. */
async function twoPlayers(tags: string[] = ["idle"]): Promise<Setup> {
	const sim = await createSimServer(app, { tags });
	sim.connect(HIRER, "Hirer", sim.now() - 15);
	sim.connect(TARGET, "Target", sim.now() - 15);
	await sim.heartbeat();
	await sim.drain();
	return {
		hirer: await qualify({ steamId: HIRER }, { gems: 2000 }),
		sim,
		target: await qualify({ steamId: TARGET }),
	};
}

/** Send one event and hand back its result. */
async function send(
	sim: SimServer,
	type: string,
	steamId: string | null,
	payload: Record<string, unknown>,
	options: FlushOptions = {}
) {
	const row = sim.emit(type, steamId, payload, { immediate: steamId !== null });
	const { results } = await sim.flush(options);
	return results.get(sim.eventId(row.seq));
}

function jobIn(answer: { result?: unknown } | undefined): HireGameJob {
	if (!answer) {
		throw new Error("the event has no answer");
	}
	return (answer.result as { job: HireGameJob }).job;
}

async function stateOf(sim: SimServer): Promise<HireServerState> {
	const res = await sim.request("GET", "/hire");
	expect(res.status).toBe(200);
	return (await res.json()) as HireServerState;
}

const OFFER = {
	kind: "target",
	maxMinutes: 60,
	minMinutes: 5,
	note: "Any class",
	pricePerMinute: 30,
};

async function ask(sim: SimServer, over: Record<string, unknown> = {}) {
	await send(sim, "hire.offer", TARGET, OFFER);
	const [offer] = (await stateOf(sim)).offers;
	return await send(sim, "hire.ask", HIRER, {
		feePercent: 10,
		minutes: 5,
		offerId: offer?.id,
		pricePerMinute: 30,
		...over,
	});
}

/** A running deal of 5 minutes that was accepted `minutes` ago. */
async function openJob(sim: SimServer, minutes = 0) {
	const { id } = jobIn(await ask(sim));
	await send(sim, "hire.answer", TARGET, { accept: true, jobId: id });
	const job = await HireJobModel.findByIdAndUpdate(id, {
		$set: { acceptedAt: new Date(Date.now() - minutes * 60_000) },
	});
	if (!job) {
		throw new Error("openJob: no job");
	}
	return { _id: job._id, id };
}

describe("the deal in game", () => {
	test("offer, question and yes, with what each side sees", async () => {
		const { hirer, sim } = await twoPlayers();
		const asked = await ask(sim);
		expect(asked?.status).toBe("applied");
		expect(jobIn(asked)).toMatchObject({
			askerSteamId: HIRER,
			hirerName: "Hirer",
			status: "asked",
			targetSteamId: TARGET,
			totalGems: 150,
			waitWhy: "",
		});
		expect(jobIn(asked).answerIn).toBeGreaterThan(100);

		const yes = await send(sim, "hire.answer", TARGET, {
			accept: true,
			jobId: jobIn(asked).id,
		});
		expect(jobIn(yes)).toMatchObject({ status: "waiting", waitWhy: "start" });
		expect(await gemsOf(hirer)).toBe(1850);

		const state = await stateOf(sim);
		expect(state.feePercent).toBe(10);
		expect(state.jobs.map((j) => j.status)).toEqual(["waiting"]);
		// Busy: the offer is off the list.
		expect(state.offers).toEqual([]);
	});

	test("a new price from the game keeps the note written on the site", async () => {
		const { sim } = await twoPlayers();
		await send(sim, "hire.offer", TARGET, OFFER);
		const { note, ...terms } = OFFER;
		await send(sim, "hire.offer", TARGET, { ...terms, pricePerMinute: 40 });
		expect((await stateOf(sim)).offers).toMatchObject([
			{ note, pricePerMinute: 40 },
		]);
	});

	test("the yes sent twice, in parallel and with a lost answer holds the gems once", async () => {
		const { hirer, sim } = await twoPlayers();
		const { id } = jobIn(await ask(sim));
		sim.emit(
			"hire.answer",
			TARGET,
			{ accept: true, jobId: id },
			{ immediate: true }
		);
		await sim.flush({ concurrent: 3, dropResponse: true });
		await sim.flush({ duplicate: true });
		await sim.drain();
		expect(await gemsOf(hirer)).toBe(1850);
		const job = await HireJobModel.findById(id).lean();
		expect(job?.status).toBe("waiting");
	});

	test("the refusal carries its code; one internet connection is refused", async () => {
		const { sim } = await twoPlayers();
		expect(await ask(sim, { pricePerMinute: 29 })).toMatchObject({
			code: "HIRE_OFFER_CHANGED",
			status: "rejected",
		});
		expect(await ask(sim, { sameAddress: true })).toMatchObject({
			code: "HIRE_NOT_ALLOWED",
			status: "rejected",
		});
	});

	test("nothing of this on another server", async () => {
		const { sim } = await twoPlayers(["trade"]);
		expect(await send(sim, "hire.offer", TARGET, OFFER)).toMatchObject({
			code: "HIRE_NOT_HERE",
			status: "rejected",
		});
		expect(await stateOf(sim)).toEqual({ feePercent: 0, jobs: [], offers: [] });
	});
});

describe("the clock in game", () => {
	test("the full time pays the target once, however often it is sent", async () => {
		const { sim, target } = await twoPlayers();
		const { _id, id } = await openJob(sim, 6);
		await send(sim, "hire.clock", null, {
			jobId: id,
			state: "run",
			worked: 60,
		});
		sim.emit("hire.clock", null, { jobId: id, state: "run", worked: 300 });
		await sim.flush({ concurrent: 3, dropResponse: true });
		await sim.drain();
		await send(sim, "hire.clock", null, {
			jobId: id,
			state: "left",
			worked: 300,
		});
		expect(await gemsOf(target)).toBe(135);
		expect(await expectBalanced(_id)).toMatchObject({
			endedWhy: "full",
			status: "done",
		});
	});

	test("a map change and a restart keep the job and its minutes", async () => {
		const { sim } = await twoPlayers();
		const { _id, id } = await openJob(sim, 3);
		await send(sim, "hire.clock", null, {
			jobId: id,
			state: "map",
			worked: 90,
		});
		sim.mapChange("cp_dustbowl");
		sim.reboot();
		const [job] = (await stateOf(sim)).jobs;
		expect(job).toMatchObject({
			id,
			status: "waiting",
			waitWhy: "map",
			workedSeconds: 90,
		});
		expect(job?.waitIn).toBeGreaterThan(14 * 60);
		const on = await send(sim, "hire.clock", null, {
			jobId: id,
			state: "run",
			worked: 120,
		});
		expect(jobIn(on)).toMatchObject({ status: "running", workedSeconds: 120 });
		await expectBalanced(_id);
	});

	test("ending early pays the minutes the server counted", async () => {
		const { hirer, sim, target } = await twoPlayers();
		const { _id, id } = await openJob(sim, 3);
		const done = await send(sim, "hire.end", HIRER, { jobId: id, worked: 125 });
		expect(jobIn(done)).toMatchObject({
			endedWhy: "hirer",
			feeGems: 6,
			paidGems: 54,
			refundedGems: 90,
			status: "done",
		});
		expect(await gemsOf(target)).toBe(54);
		expect(await gemsOf(hirer)).toBe(1940);
		await expectBalanced(_id);
	});
});

// Several contracts at a time (#1858) through the game API: the places with
// and without Titan+, what happens when Titan+ ends, counters that move more
// than one contract, and that claiming or dropping one leaves the others.
import { describe, expect, test } from "bun:test";

import {
	CONTRACTS_CONFIG_KEY,
	ContractModel,
	ContractOfferModel,
	ContractRunModel,
	ContractsConfigModel,
	ContractTaskModel,
	GameContractMetaModel,
	GameContractRewardModel,
	ProfileModel,
} from "@hype/db";
import { ContractsSectionSchema } from "@hype/game-contract";

import { stepsDuring } from "../testing/steps";
import {
	A,
	counters,
	credits,
	DAY,
	emit,
	join,
	result,
	resultOf,
	sectionOf,
	seedModules,
	seedStore,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";

setupSuite();

/** `count` contracts of 5 kills that pay 20 credits, with two offers each. */
async function seedContracts(count: number): Promise<string[]> {
	await ContractsConfigModel.create({
		key: CONTRACTS_CONFIG_KEY,
		places: 3,
		placesPlus: 5,
	});
	const store = await seedStore();
	const { kill } = await seedModules();
	const contracts = await ContractModel.insertMany(
		Array.from({ length: count }, (_, i) => ({
			enabled: true,
			name: `Contract ${i + 1}`,
		}))
	);
	const ids = contracts.map((c) => c._id);
	await GameContractMetaModel.insertMany(
		ids.map((contractId) => ({
			author: "Saxton Hale",
			contractId,
			level: 1,
			timeLimitSeconds: 86_400,
		}))
	);
	await ContractTaskModel.insertMany(
		ids.map((contractId) => ({
			contractId,
			description: "Kills",
			goal: 5,
			lawModuleId: kill,
		}))
	);
	await GameContractRewardModel.insertMany(
		ids.map((contractId) => ({
			contractId,
			itemId: store.get(2301),
			quantity: 20,
		}))
	);
	const offers = await ContractOfferModel.insertMany(
		ids.flatMap((contractId) =>
			[0, 1].map((slot) => ({
				contractId,
				expiresAt: new Date(Date.now() + DAY),
				slot,
				stockedAt: new Date(),
			}))
		)
	);
	return offers.filter((o) => o.slot === 0).map((o) => String(o._id));
}

const accept = async (offerId: string | undefined) =>
	(await emit("contracts.accept", A, { offerId }, true)).result;

/** Accept these offers one after the other; the codes of the answers. */
async function acceptAll(offerIds: readonly string[]): Promise<string[]> {
	const answers: string[] = [];
	for (const offerId of offerIds) {
		// biome-ignore lint/performance/noAwaitInLoops: the order is the test
		const answer = await accept(offerId);
		answers.push(answer?.code ?? answer?.status ?? "none");
	}
	return answers;
}

async function section() {
	const snap = await suite.sim.snapshot(A, { sections: ["contracts"] });
	return ContractsSectionSchema.parse(sectionOf(snap, "contracts"));
}

const setPlus = (until: Date | null) =>
	ProfileModel.updateOne({ steamId: A }, { $set: { plusUntil: until } });

/** The counter key of the one task of a held contract. */
const killKey = (run: { runId: string; tasks: { id: string }[] } | undefined) =>
	`contract:${run?.runId}:${run?.tasks[0]?.id}`;

describe("contract places", () => {
	test("three for everyone, five with Titan+; those held stay when it ends", async () => {
		await join(A);
		const offers = await seedContracts(6);
		expect(await acceptAll(offers.slice(0, 4))).toEqual([
			"applied",
			"applied",
			"applied",
			"ALREADY_ACTIVE",
		]);
		expect((await section()).places).toBe(3);

		await setPlus(new Date(Date.now() + DAY));
		expect(await acceptAll(offers.slice(3))).toEqual([
			"applied",
			"applied",
			"ALREADY_ACTIVE",
		]);
		expect((await section()).places).toBe(5);

		await setPlus(new Date(Date.now() - DAY));
		const { list, places } = await section();
		expect(places).toBe(3);
		expect(list.map((c) => c.name)).toEqual([
			"Contract 1",
			"Contract 2",
			"Contract 3",
			"Contract 4",
			"Contract 5",
		]);
		expect((await accept(offers[5]))?.code).toBe("ALREADY_ACTIVE");

		// All five still count, and are paid.
		counters(A, Object.fromEntries(list.map((c) => [killKey(c), 5])));
		await suite.sim.flush();
		const done = await section();
		expect(done.list.map((c) => c.status)).toEqual(
			Array.from({ length: 5 }, () => "complete")
		);
		await emit("contracts.turnIn", A, { runId: list[4]?.runId }, true);
		expect(await credits(A)).toBe(2000);
	});

	test("the same contract only once", async () => {
		await join(A);
		const [first] = await seedContracts(1);
		expect((await accept(first))?.status).toBe("applied");
		const other = await ContractOfferModel.findOne().lean();
		expect((await accept(String(other?._id)))?.code).toBe("ALREADY_HELD");
		expect(await ContractOfferModel.countDocuments()).toBe(1);
		expect(await ContractRunModel.countDocuments()).toBe(1);
	});

	test("one batch counts for every contract, once each, also when sent twice", async () => {
		await join(A);
		await acceptAll(await seedContracts(3));
		const before = await section();
		expect(before.active).toEqual(before.list[2] ?? null);
		counters(A, Object.fromEntries(before.list.map((c) => [killKey(c), 2])));
		const step = await suite.sim.flush({ duplicate: true });
		expect(step.responses[0]?.body?.hot[A]).toMatchObject({
			// A plugin that knows one contract reads the newest one.
			"contracts.active.tasks.0.progress": "2",
			"contracts.list.0.tasks.0.progress": "2",
			"contracts.list.1.tasks.0.progress": "2",
			"contracts.list.2.tasks.0.progress": "2",
		});
		const after = await section();
		expect(after.list.map((c) => c.tasks[0]?.progress)).toEqual([2, 2, 2]);
		expect(after.active?.tasks[0]?.progress).toBe(2);
	});

	test("three contracts in one batch take no more steps than one (#4611)", async () => {
		await join(A);
		await acceptAll(await seedContracts(3));
		const { list } = await section();
		const count = (runs: typeof list) => {
			counters(A, Object.fromEntries(runs.map((c) => [killKey(c), 1])));
			return stepsDuring(() => suite.sim.flush());
		};
		await count(list.slice(0, 1));
		const one = await count(list.slice(0, 1));
		const three = await count(list);
		expect(one.length).toBeGreaterThan(0);
		expect(three.length).toBe(one.length);
		expect((await section()).list.map((c) => c.tasks[0]?.progress)).toEqual([
			3, 1, 1,
		]);
	});

	test("in one batch each contract counts only its own task, and one is done (#4611)", async () => {
		await join(A);
		await acceptAll(await seedContracts(3));
		const { list } = await section();
		const [first, second, third] = list;
		const mixed = `contract:${second?.runId}:${third?.tasks[0]?.id}`;
		const id = counters(A, {
			[killKey(first)]: 5,
			[killKey(second)]: 2,
			[mixed]: 3,
		});
		const { ignored } = resultOf<{ ignored: string[] }>(await result(id));
		expect(ignored).toEqual([mixed]);
		const after = await section();
		expect(after.list.map((c) => [c.status, c.tasks[0]?.progress])).toEqual([
			["complete", 5],
			["active", 2],
			["active", 0],
		]);
	});

	test("a finished contract frees its place and is paid once; the others go on", async () => {
		await join(A, 1_000_000);
		const offers = await seedContracts(4);
		await acceptAll(offers.slice(0, 3));
		const { list } = await section();
		const [first, second, third] = list;
		counters(A, { [killKey(first)]: 5, [killKey(second)]: 1 });
		await suite.sim.flush();
		// Not claimed yet, and the fourth has room already.
		expect((await accept(offers[3]))?.status).toBe("applied");

		const paid = { runId: first?.runId };
		expect((await emit("contracts.turnIn", A, paid, true)).result?.status).toBe(
			"applied"
		);
		expect((await emit("contracts.turnIn", A, paid, true)).result?.code).toBe(
			"NOT_COMPLETE"
		);
		expect(await credits(A)).toBe(1_002_000);

		const drop = await emit(
			"contracts.abandon",
			A,
			{ runId: third?.runId },
			true
		);
		expect(drop.result?.status).toBe("applied");
		const left = await section();
		expect(left.list.map((c) => [c.name, c.tasks[0]?.progress])).toEqual([
			["Contract 2", 1],
			["Contract 4", 0],
		]);
		const late = counters(A, { [killKey(first)]: 1, [killKey(second)]: 1 });
		expect(resultOf<{ ignored: string[] }>(await result(late)).ignored).toEqual(
			[killKey(first)]
		);
		expect((await section()).list[0]?.tasks[0]?.progress).toBe(2);
	});
});

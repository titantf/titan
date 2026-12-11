// Shared setup and helpers of the challenges-contracts domain suites
// (challenges-contracts.test.ts, challenges-contracts.contracts.test.ts).
import { beforeAll, beforeEach, setDefaultTimeout } from "bun:test";

import {
	InventoryItemModel,
	LawModuleModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import type { EventResult } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { createSimServer } from "../testing/sim";
import { clearCatalogCache } from "./challenges";

export const A = "76561198000004321";
export const B = "76561198000000001";
export const DAY = 86_400_000;

/** The app and sim server of the running suite (set by setupSuite). */
export const suite = {} as { app: App; sim: SimServer };

export type Id = mongoose.Types.ObjectId;

/** Registers the suite's database setup and a fresh sim server per test. */
export function setupSuite(): void {
	setDefaultTimeout(30_000);
	beforeAll(async () => {
		suite.app = await setupGameTests([
			"Challenge",
			"ChallengeCategory",
			"ChallengeReward",
			"ChallengeSet",
			"ChallengeSetReward",
			"ChallengeUserState",
			"CommunityChallenge",
			"CommunityChallengeContribution",
			"CommunityChallengeWeek",
			"Contract",
			"ContractOffer",
			"ContractRun",
			"ContractTask",
			"FlairUnlock",
			"LawModule",
			"UserChallenge",
		]);
	}, 120_000);

	beforeEach(async () => {
		await clearGameDb();
		clearCatalogCache();
		suite.sim = await createSimServer(suite.app);
	});
}

/* --------------------------------- helpers --------------------------------- */

export async function join(steamId: string, balance = 0): Promise<Id> {
	// Counter allowances are cumulative per session (§9.3): start it 15 s ago.
	suite.sim.connect(steamId, undefined, suite.sim.now() - 15);
	await suite.sim.drain();
	const profile = await ProfileModel.findOneAndUpdate(
		{ steamId },
		{ $set: { credits: balance } },
		{ returnDocument: "after" }
	).lean();
	if (!profile) {
		throw new Error("no profile");
	}
	return profile.userId as Id;
}

export function sectionOf(
	snap: { body: Record<string, unknown> | null },
	name: string
): unknown {
	const sections = snap.body?.sections as Record<string, unknown> | undefined;
	return sections?.[name];
}

export function resultOf<T>(r: EventResult | undefined): T {
	if (!r) {
		throw new Error("no result");
	}
	return r.result as T;
}

export function dataOf<T>(n: { data: unknown } | undefined): T {
	if (!n) {
		throw new Error("no notice");
	}
	return n.data as T;
}

export async function credits(steamId: string): Promise<number> {
	const p = await ProfileModel.findOne({ steamId }, { credits: 1 }).lean();
	return p?.credits ?? 0;
}

export async function items(steamId: string) {
	return await InventoryItemModel.countDocuments({ steamId });
}

export async function seedStore() {
	const docs = await StoreItemModel.insertMany([
		{ legacyId: 2301, name: "Credits", quality: "Mythic", type: "Display" },
		{ legacyId: 2302, name: "XP", quality: "Mythic", type: "Display" },
		{ legacyId: 2303, name: "Gems", quality: "Mythic", type: "Display" },
		{
			legacyId: 3226,
			name: "Battle Pass XP",
			quality: "Mythic",
			type: "Display",
		},
		{
			legacyId: 2518,
			name: "Legendary Chest",
			quality: "Legendary",
			type: "Chest",
		},
		{
			legacyId: 5000,
			name: "Name Tag",
			quality: "Rare",
			type: "Miscellaneous",
		},
	]);
	return new Map(docs.map((d) => [d.legacyId as number, d._id as Id]));
}

export async function seedModules() {
	const [kill, damage] = await LawModuleModel.insertMany([
		{ code: "kill" },
		{ code: "damage" },
	]);
	return { damage: damage?._id as Id, kill: kill?._id as Id };
}

export async function result(id: string): Promise<EventResult | undefined> {
	const out = await suite.sim.flush();
	return out.results.get(id);
}

/** Emit, flush, return the result of the emitted event. */
export async function emit(
	type: string,
	steamId: string,
	payload: Record<string, unknown>,
	immediate = false
) {
	const row = suite.sim.emit(type, steamId, payload, { immediate });
	return {
		id: suite.sim.eventId(row.seq),
		result: await result(suite.sim.eventId(row.seq)),
	};
}

export function counters(
	steamId: string,
	values: Record<string, number>
): string {
	for (const [key, delta] of Object.entries(values)) {
		suite.sim.counter(steamId, key, delta);
	}
	suite.sim.flushCounters(steamId);
	const row = suite.sim.outbox.at(-1);
	if (!row) {
		throw new Error("no counter row");
	}
	return suite.sim.eventId(row.seq);
}

/**
 * Transactions started / committed by THIS process's driver sessions while
 * counting (an attempt that did not commit was aborted or retried).
 */
export function countTransactions() {
	const proto = mongoose.mongo.ClientSession.prototype;
	const { commitTransaction, startTransaction } = proto;
	let started = 0;
	let committed = 0;
	proto.startTransaction = function counted(
		this: mongoose.mongo.ClientSession,
		...args: Parameters<typeof startTransaction>
	) {
		started += 1;
		return startTransaction.apply(this, args);
	};
	proto.commitTransaction = async function counted(
		this: mongoose.mongo.ClientSession,
		...args: Parameters<typeof commitTransaction>
	) {
		const outcome = await commitTransaction.apply(this, args);
		committed += 1;
		return outcome;
	};
	return {
		stop() {
			proto.startTransaction = startTransaction;
			proto.commitTransaction = commitTransaction;
			return { aborted: started - committed, committed };
		},
	};
}

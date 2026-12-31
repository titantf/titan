// Class contract ranks (./ranks.ts) and the ladder's seed
// (./rank-contracts-seed.ts): the staff-tuned rules, what counts as a clear,
// the `contracts.accept` gate (`RANK_LOCKED`), the rank's default time limit
// and an idempotent, all-or-nothing seed.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_ranks?replicaSet=rs0 \
//      bun test src/services/game/challenges-contracts/ranks.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { type ClassTier, RANK_DEFAULTS } from "@hype/contracts/contract-ranks";
import {
	ContractModel,
	ContractOfferModel,
	ContractRankRuleModel,
	ContractRunModel,
	ContractTaskModel,
	GameContractMetaModel,
	GameContractRewardModel,
	LawModuleModel,
	mongoose,
	ProfileModel,
	ServerLogModel,
	StoreItemModel,
} from "@hype/db";
import { ContractsSectionSchema } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { contractOfferDetail } from "./contract-offers";
import { RANK_CONTRACTS } from "./rank-contracts-data";
import { seedRankContracts } from "./rank-contracts-seed";
import { rankClears, rankRules, updateRankRules } from "./ranks";

setDefaultTimeout(30_000);

const A = "76561198000004321";
const DAY = 86_400_000;
/** 30,000 XP: level 25, the S Class default. */
const LEVEL_25_XP = 30_000;

type Id = mongoose.Types.ObjectId;

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([
		"Contract",
		"ContractOffer",
		"ContractRankRule",
		"ContractRun",
		"ContractTask",
		"GameContractMeta",
		"LawModule",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await ContractRankRuleModel.deleteMany({});
	sim = await createSimServer(app);
});

async function join(steamId: string, score: number): Promise<Id> {
	sim.connect(steamId, undefined, sim.now() - 15);
	await sim.drain();
	const profile = await ProfileModel.findOneAndUpdate(
		{ steamId },
		{ $set: { score } },
		{ returnDocument: "after" }
	).lean();
	if (!profile) {
		throw new Error("no profile");
	}
	return profile.userId as Id;
}

/** A contract with one kill task and one live offer; `tier` makes it ranked. */
async function contract(options: {
	category: "job" | "side" | "class";
	tier?: ClassTier;
	timeLimitSeconds?: number;
}) {
	const kill =
		(await LawModuleModel.findOne({ code: "kill" }).lean()) ??
		(await LawModuleModel.create({ code: "kill" }));
	const c = await ContractModel.create({ enabled: true, name: "Ranked" });
	await GameContractMetaModel.create({
		author: "Titan Guild",
		category: options.category,
		contractId: c._id,
		level: 5,
		tier: options.tier ?? null,
		timeLimitSeconds: options.timeLimitSeconds ?? 0,
	});
	await ContractTaskModel.create({
		contractId: c._id,
		description: "Kills",
		goal: 10,
		lawModuleId: kill._id,
	});
	const offer = await ContractOfferModel.create({
		contractId: c._id,
		expiresAt: new Date(Date.now() + DAY),
		stockedAt: new Date(),
	});
	return { contractId: c._id as Id, offerId: String(offer._id) };
}

/** Finished runs of `contractId` for the player (completedAt set). */
async function finished(
	userId: Id,
	contractId: Id,
	count: number,
	category: string | null
) {
	await ContractRunModel.insertMany(
		Array.from({ length: count }, () => ({
			acceptedAt: new Date(Date.now() - DAY),
			...(category ? { category } : {}),
			completedAt: new Date(),
			contractId,
			status: "rewarded",
			userId,
		}))
	);
}

async function accept(steamId: string, offerId: string) {
	const row = sim.emit(
		"contracts.accept",
		steamId,
		{ offerId },
		{
			immediate: true,
		}
	);
	const out = await sim.flush();
	return out.results.get(sim.eventId(row.seq));
}

const actor = { id: new mongoose.Types.ObjectId(), name: "Admin" };

describe("rank rules", () => {
	test("defaults until staff change them; changes are audited", async () => {
		expect(await rankRules()).toEqual(RANK_DEFAULTS);
		const next = {
			...RANK_DEFAULTS,
			ss: { clears: 5, minLevel: 40, timeLimitDays: 12 },
		};
		expect(await updateRankRules(next, actor, "tuning")).toEqual(next);
		expect(await ContractRankRuleModel.countDocuments()).toBe(1);
		const log = await ServerLogModel.findOne({}, { message: 1 }).lean();
		expect(log?.message).toContain(
			"SS Class level 35, 3 clears, 10 days → SS Class level 40, 5 clears, 12 days"
		);
		// Saving the same ladder again writes and logs nothing.
		await updateRankRules(next, actor, "again");
		expect(await ServerLogModel.countDocuments()).toBe(1);
	});
});

describe("rank clears", () => {
	test("finished job and ranked runs count; side and unfinished do not", async () => {
		const userId = await join(A, 0);
		const job = await contract({ category: "job" });
		const side = await contract({ category: "side" });
		const s = await contract({ category: "class", tier: "s" });
		await finished(userId, job.contractId, 3, "job");
		await finished(userId, job.contractId, 2, null);
		await finished(userId, side.contractId, 4, "side");
		await finished(userId, s.contractId, 2, "class");
		await ContractRunModel.create({
			acceptedAt: new Date(),
			category: "class",
			contractId: s.contractId,
			status: "active",
			userId,
		});
		const clears = await rankClears(userId);
		expect(clears.job).toBe(5);
		expect(clears.s).toBe(2);
		expect(clears.ss).toBe(0);
	});
});

describe("rank clears of workshop contracts", () => {
	test("a contract that a player wrote never counts for a rank", async () => {
		const userId = await join(A, LEVEL_25_XP);
		const job = await contract({ category: "job" });
		const workshop = await contract({ category: "job" });
		await ContractModel.updateOne(
			{ _id: workshop.contractId },
			{ $set: { kind: "player" } }
		);
		await finished(userId, job.contractId, 9, "job");
		await finished(userId, workshop.contractId, 5, "job");
		await finished(userId, workshop.contractId, 1, null);
		expect((await rankClears(userId)).job).toBe(9);

		const s = await contract({ category: "class", tier: "s" });
		expect((await accept(A, s.offerId))?.message).toBe(
			"Finish 10 market contracts first. You have 9."
		);
	});
});

describe("contracts.accept on a ranked contract", () => {
	test("needs the rank's level, then the clears of the rank below", async () => {
		const userId = await join(A, 1000);
		const s = await contract({ category: "class", tier: "s" });
		const low = await accept(A, s.offerId);
		expect(low?.code).toBe("RANK_LOCKED");
		expect(low?.message).toBe("Needs level 25. You are level 1.");
		// A rejected accept leaves the offer on the board.
		expect(await ContractOfferModel.countDocuments()).toBe(1);

		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { score: LEVEL_25_XP } }
		);
		const noClears = await accept(A, s.offerId);
		expect(noClears?.code).toBe("RANK_LOCKED");
		expect(noClears?.message).toBe(
			"Finish 10 market contracts first. You have 0."
		);

		const job = await contract({ category: "job" });
		await finished(userId, job.contractId, 10, "job");
		expect((await accept(A, s.offerId))?.status).toBe("applied");
	});

	test("SS Class counts S Class clears; staff can lower the bar", async () => {
		const userId = await join(A, LEVEL_25_XP);
		const ss = await contract({ category: "class", tier: "ss" });
		const locked = await accept(A, ss.offerId);
		expect(locked?.message).toBe("Needs level 35. You are level 25.");
		await updateRankRules(
			{ ...RANK_DEFAULTS, ss: { clears: 1, minLevel: 20, timeLimitDays: 10 } },
			actor,
			"event week"
		);
		expect((await accept(A, ss.offerId))?.message).toBe(
			"Finish 1 S Class contract first. You have 0."
		);
		const s = await contract({ category: "class", tier: "s" });
		await finished(userId, s.contractId, 1, "class");
		expect((await accept(A, ss.offerId))?.status).toBe("applied");
	});

	test("a ranked contract without its own time limit gets its rank's", async () => {
		const userId = await join(A, 10_000_000);
		const job = await contract({ category: "job" });
		await finished(userId, job.contractId, 10, "job");
		const s = await contract({ category: "class", tier: "s" });
		expect((await accept(A, s.offerId))?.status).toBe("applied");
		const snap = await sim.snapshot(A, { sections: ["contracts"] });
		const { contracts } = (snap.body?.sections ?? {}) as Record<
			string,
			unknown
		>;
		const { active } = ContractsSectionSchema.parse(contracts);
		expect(active?.tier).toBe("s");
		expect(active?.timeLimit).toBe(7 * 86_400);
	});

	test("unranked contracts are not gated", async () => {
		await join(A, 0);
		const job = await contract({ category: "job" });
		expect((await accept(A, job.offerId))?.status).toBe("applied");
	});
});

describe("offer details in game", () => {
	test("a ranked offer says what it needs and follows staff changes", async () => {
		const sss = await contract({ category: "class", tier: "sss" });
		const job = await contract({ category: "job" });
		const before = await contractOfferDetail(String(sss.contractId));
		expect(before?.tier).toBe("sss");
		expect(before?.rankRequirement).toBe(
			"Level 50 and 3 finished SS Class contracts"
		);
		await updateRankRules(
			{ ...RANK_DEFAULTS, sss: { clears: 1, minLevel: 40, timeLimitDays: 14 } },
			actor,
			"event week"
		);
		const after = await contractOfferDetail(String(sss.contractId));
		expect(after?.rankRequirement).toBe(
			"Level 40 and 1 finished SS Class contract"
		);
		const plain = await contractOfferDetail(String(job.contractId));
		expect(plain?.rankRequirement).toBeNull();
	});
});

describe("seedRankContracts", () => {
	const codes = [
		...new Set(RANK_CONTRACTS.flatMap((c) => c.tasks.map((t) => t.module))),
	];
	const store = () =>
		StoreItemModel.insertMany([
			{ legacyId: 2301, name: "Credits", quality: "Mythic", type: "Display" },
			{ legacyId: 2302, name: "XP", quality: "Mythic", type: "Display" },
			{ legacyId: 2303, name: "Gems", quality: "Mythic", type: "Display" },
			{ legacyId: 2516, name: "Chest", quality: "Rare", type: "Miscellaneous" },
			{ legacyId: 2517, name: "Chest", quality: "Epic", type: "Miscellaneous" },
			{
				legacyId: 2518,
				name: "Chest",
				quality: "Legendary",
				type: "Miscellaneous",
			},
		]);

	test("creates two contracts per rank once, then leaves them alone", async () => {
		await store();
		await LawModuleModel.insertMany(codes.map((code) => ({ code })));
		const first = await seedRankContracts();
		expect(first.created).toHaveLength(RANK_CONTRACTS.length);
		expect(first.skipped).toEqual([]);
		const metas = await GameContractMetaModel.find({}, { tier: 1 }).lean();
		for (const tier of ["s", "ss", "sss", "grand", "year10", "year100"]) {
			expect(metas.filter((m) => m.tier === tier)).toHaveLength(2);
		}
		const hunt = await ContractModel.findOne({
			name: "The Hundred Year Hunt",
		}).lean();
		expect(hunt?.chance).toBe(10);
		expect(
			await ContractTaskModel.countDocuments({ contractId: hunt?._id })
		).toBe(6);
		const rewards = await GameContractRewardModel.find({
			contractId: hunt?._id,
		}).lean();
		// Credits, XP, gems, 3 Legendary chests, and the contract's own title and
		// name tag (Centurion) since #749 v2.
		expect(rewards.map((r) => r.quantity).sort((a, b) => a - b)).toEqual([
			1, 1, 3, 12_000, 35_000, 2_000_000,
		]);
		const nine = await ContractModel.findOne({
			name: "The Nine Disciplines",
		}).lean();
		const tasks = await ContractTaskModel.find({
			contractId: nine?._id,
		}).lean();
		expect(tasks).toHaveLength(10);
		expect(
			tasks.find((t) => t.description === "Get 800 kills as Spy")?.filter
		).toMatchObject({ self: { classes: ["spy"] } });

		const again = await seedRankContracts();
		expect(again.created).toEqual([]);
		expect(again.existing).toHaveLength(RANK_CONTRACTS.length);
		expect(await ContractModel.countDocuments()).toBe(RANK_CONTRACTS.length);
	});

	test("a contract missing a module is skipped whole and reported", async () => {
		await store();
		await LawModuleModel.insertMany(
			codes.filter((c) => c !== "top_damage").map((code) => ({ code }))
		);
		const report = await seedRankContracts({ enabled: false });
		const skipped = report.skipped.map((s) => s.name).sort();
		expect(skipped).toEqual(["The Decade Hunt", "The Hundred Year Hunt"]);
		expect(report.skipped[0]?.missing).toEqual(['LAW module "top_damage"']);
		expect(await ContractModel.countDocuments()).toBe(
			RANK_CONTRACTS.length - 2
		);
		expect(await ContractModel.countDocuments({ enabled: true })).toBe(0);
		expect(await ContractModel.exists({ name: "The Decade Hunt" })).toBeNull();
	});
});

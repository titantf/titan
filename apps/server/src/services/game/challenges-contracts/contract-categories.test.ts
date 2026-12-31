// Contract categories (job, side, class) through the game API: the accept
// gates (class level, side daily cap), free side drops, the overdue sweep's
// rules (finished runs are never charged, side runs expire at no cost) and
// the played seconds the hub estimates from.
//
// Run: bun test src/services/game/challenges-contracts/contract-categories.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	CLASS_TIERS,
	CONTRACT_CATEGORIES,
	CONTRACT_GRACE_SECONDS,
} from "@hype/contracts/contract-time";
import { GUILD_CONTRACT_TAKES_MAX } from "@hype/contracts/guild-picks-rules";
import { weekStart } from "@hype/contracts/guilds-week";
import {
	CONTRACTS_CONFIG_KEY,
	ContractModel,
	ContractOfferModel,
	ContractRunModel,
	ContractsConfigModel,
	ContractTaskModel,
	GameContractMetaModel,
	GuildContractWeekModel,
	GuildMemberModel,
	LawModuleModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ProfileModel,
} from "@hype/db";
import {
	CLASS_CONTRACT_TIERS,
	CONTRACT_FEES,
	contractOverdueFeeCents,
	type EventResult,
	CONTRACT_CATEGORIES as GAME_CATEGORIES,
} from "@hype/game-contract";
import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { sweepOverdueContracts } from "./contract-sweep";

const ABANDON_REASON_RE = /contracts.abandon/;

setDefaultTimeout(30_000);

const A = "76561198000004321";
const DAY = 86_400_000;
type Id = mongoose.Types.ObjectId;

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([
		"Contract",
		"ContractOffer",
		"ContractRun",
		"ContractTask",
		"ContractsConfig",
		"GameContractMeta",
		"LawModule",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	sim = await createSimServer(app);
});

async function join(
	steamId: string,
	balance = 0,
	secondsAgo = 15
): Promise<Id> {
	sim.connect(steamId, undefined, sim.now() - secondsAgo);
	await sim.drain();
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

async function seed(
	meta: { category: "job" | "side" | "class"; minLevel?: number },
	offers = 3
) {
	const [kill] = await LawModuleModel.insertMany([{ code: "kill" }]);
	const contract = await ContractModel.create({ enabled: true, name: "Run" });
	await GameContractMetaModel.create({
		contractId: contract._id,
		level: 3,
		timeLimitSeconds: 3600,
		...meta,
		tier: meta.category === "class" ? "s" : null,
	});
	await ContractTaskModel.create({
		contractId: contract._id,
		description: "Kills",
		goal: 5,
		lawModuleId: kill?._id,
	});
	const rows = await ContractOfferModel.insertMany(
		Array.from({ length: offers }, (_, slot) => ({
			contractId: contract._id,
			expiresAt: new Date(Date.now() + DAY),
			slot,
			stockedAt: new Date(),
		}))
	);
	return { contractId: contract._id, offerIds: rows.map((o) => String(o._id)) };
}

async function emit(type: string, payload: Record<string, unknown>) {
	const row = sim.emit(type, A, payload, { immediate: true });
	const out = await sim.flush();
	return out.results.get(sim.eventId(row.seq)) as EventResult;
}

const result = <T>(r: EventResult) => r.result as T;

describe("shared constants", () => {
	test("the site's clock and the game contract agree", () => {
		expect(CONTRACT_GRACE_SECONDS).toBe(CONTRACT_FEES.overdueGraceSeconds);
		expect([...CONTRACT_CATEGORIES]).toEqual([...GAME_CATEGORIES]);
		expect([...CLASS_TIERS]).toEqual([...CLASS_CONTRACT_TIERS]);
	});
});

describe("accept gates", () => {
	test("a class contract needs the player level; the offer stays", async () => {
		await join(A);
		// Class contracts are ranked (./ranks.ts): the rank gate asks for the
		// higher of the rank's level (S: 25) and the contract's own.
		const { offerIds } = await seed({ category: "class", minLevel: 30 });
		const res = await emit("contracts.accept", { offerId: offerIds[0] });
		expect(res.status).toBe("rejected");
		expect(res.code).toBe("RANK_LOCKED");
		expect(res.message).toContain("Needs level 30");
		expect(await ContractOfferModel.countDocuments()).toBe(3);
		expect(await ContractRunModel.countDocuments()).toBe(0);
	});

	test("side contracts stop at the daily cap", async () => {
		await join(A);
		await ContractsConfigModel.create({
			key: CONTRACTS_CONFIG_KEY,
			sidePerDay: 1,
		});
		const { offerIds } = await seed({ category: "side" });
		const first = await emit("contracts.accept", { offerId: offerIds[0] });
		expect(first.status).toBe("applied");
		const { runId } = result<{ runId: string }>(first);
		const run = await ContractRunModel.findById(runId).lean();
		expect(run).toMatchObject({ category: "side", playedSeconds: 0 });
		// Dropping a side contract costs nothing, even with no credits.
		const drop = await emit("contracts.abandon", { runId });
		expect(result<{ chargedCents: number }>(drop).chargedCents).toBe(0);
		expect(
			await LedgerEntryModel.countDocuments({ reason: ABANDON_REASON_RE })
		).toBe(0);
		const second = await emit("contracts.accept", { offerId: offerIds[1] });
		expect(second.code).toBe("SIDE_LIMIT");
	});
});

describe("a contract the player's guild picked (#4303)", () => {
	test("in game it stops at the takes of one week, by its offer as well", async () => {
		const userId = await join(A);
		const { contractId, offerIds } = await seed({ category: "job" });
		const guildId = new mongoose.Types.ObjectId();
		await GuildMemberModel.create({ guildId, steamId: A, userId });
		await GuildContractWeekModel.create({
			guildId,
			members: 1,
			picks: [{ contractId, pickedAt: new Date(), pickedById: userId }],
			weekStart: new Date(weekStart(Date.now())),
		});
		await ContractRunModel.insertMany(
			Array.from({ length: GUILD_CONTRACT_TAKES_MAX }, () => ({
				acceptedAt: new Date(),
				category: "job",
				contractId,
				status: "rewarded",
				steamId: A,
				userId,
			}))
		);
		const [offerId] = offerIds;
		for (const payload of [
			{ contractId: String(contractId), offerId },
			{ offerId },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one accept after the other
			const res = await emit("contracts.accept", payload);
			expect(res.status).toBe("rejected");
			expect(res.code).toBe("GUILD_LIMIT");
		}
		expect(await ContractOfferModel.countDocuments()).toBe(3);
		expect(await ContractRunModel.countDocuments()).toBe(
			GUILD_CONTRACT_TAKES_MAX
		);
	});
});

describe("overdue sweep", () => {
	test("finished runs are never charged; side runs expire for free", async () => {
		const userId = await join(A, 100_000);
		const job = await seed({ category: "job" });
		const side = await seed({ category: "side" });
		const old = new Date(Date.now() - 4 * DAY);
		const [finished, unfinished, sideRun] = await ContractRunModel.create([
			{
				acceptedAt: old,
				category: "job",
				completedAt: old,
				contractId: job.contractId,
				status: "complete",
				userId,
			},
			{
				acceptedAt: new Date(Date.now() - 2 * DAY),
				category: "job",
				contractId: job.contractId,
				status: "active",
				userId,
			},
			{
				acceptedAt: new Date(Date.now() - 2 * 3600 * 1000),
				category: "side",
				contractId: side.contractId,
				status: "active",
				userId,
			},
		]);
		const swept = await sweepOverdueContracts();
		expect(swept).toMatchObject({ expired: 1, marked: 0 });
		const status = async (id: unknown) =>
			(await ContractRunModel.findById(id).lean())?.status;
		expect(await status(finished?._id)).toBe("complete");
		// 2 days after a 1 hour limit: still inside the grace time.
		expect(await status(unfinished?._id)).toBe("active");
		expect(await status(sideRun?._id)).toBe("expired");
		expect(await NotificationModel.countDocuments()).toBe(0);
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		expect(profile?.credits).toBe(100_000);
		// Past the grace time the unfinished job is charged, once.
		const later = new Date(Date.now() + DAY);
		const [a, b] = await Promise.all([
			sweepOverdueContracts(later),
			sweepOverdueContracts(later),
		]);
		expect((a?.marked ?? 0) + (b?.marked ?? 0)).toBe(1);
		expect(await status(unfinished?._id)).toBe("overdue");
		expect(await status(finished?._id)).toBe("complete");
		const after = await ProfileModel.findOne({ steamId: A }).lean();
		expect(after?.credits).toBe(100_000 - contractOverdueFeeCents(3));
	});

	test("runs behind older ones that still have time are closed too", async () => {
		const userId = await join(A);
		const ids: Record<string, unknown> = {};
		for (const category of ["job", "side"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one contract after the other
			const long = await seed({ category });
			await GameContractMetaModel.updateOne(
				{ contractId: long.contractId },
				{ $set: { timeLimitSeconds: 30 * 86_400 } }
			);
			const short = await seed({ category });
			const run = { category, status: "active" as const, userId };
			const old = new Date(Date.now() - 10 * DAY);
			// Two runs of the same moment: the next page starts between them.
			await ContractRunModel.create([
				{ ...run, acceptedAt: old, contractId: long.contractId },
				{ ...run, acceptedAt: old, contractId: long.contractId },
			]);
			const ended = await ContractRunModel.create({
				...run,
				acceptedAt: new Date(Date.now() - 4 * DAY),
				contractId: short.contractId,
			});
			ids[category] = ended._id;
		}
		expect(await sweepOverdueContracts(new Date(), 1)).toMatchObject({
			expired: 1,
			marked: 1,
		});
		const status = async (id: unknown) =>
			(await ContractRunModel.findById(id).lean())?.status;
		expect(await status(ids.job)).toBe("overdue");
		expect(await status(ids.side)).toBe("expired");
		expect(await ContractRunModel.countDocuments({ status: "active" })).toBe(4);
	});
});

describe("a side contract that expired before its last points arrived", () => {
	const HOUR = 3600;

	/** A run at 4 of 5 whose time ran out 30 seconds ago; the sweep expired it. */
	async function expiredRun(fields: Record<string, unknown> = {}) {
		const userId = await join(A, 0, 120);
		const { contractId } = await seed({ category: "side" });
		const template = await ContractTaskModel.findOne({ contractId }).lean();
		const run = await ContractRunModel.create({
			acceptedAt: new Date(Date.now() - (HOUR + 30) * 1000),
			category: "side",
			contractId,
			status: "active",
			userId,
			...fields,
		});
		const task = await ContractTaskModel.create({
			contractId,
			description: "Kills",
			goal: 5,
			lawModuleId: template?.lawModuleId,
			progress: 4,
			runId: run._id,
		});
		expect(await sweepOverdueContracts()).toMatchObject({ expired: 1 });
		return { key: `contract:${run._id}:${task._id}`, runId: run._id };
	}

	/** One point, made `ago` seconds before now. */
	async function sendPoint(key: string, ago: number) {
		const to = sim.now() - ago;
		sim.emit(
			"counters.delta",
			A,
			{ counters: [{ delta: 1, key }], from: to - 15, to },
			{ occurredAt: to }
		);
		await sim.flush();
	}

	const statusOf = async (id: unknown) =>
		(await ContractRunModel.findById(id).lean())?.status;

	test("points made in time finish it", async () => {
		const { key, runId } = await expiredRun();
		await sendPoint(key, 60);
		expect(await statusOf(runId)).toBe("complete");
	});

	test("points made after its time do not", async () => {
		const { key, runId } = await expiredRun();
		await sendPoint(key, 0);
		expect(await statusOf(runId)).toBe("expired");
	});

	test("one whose entry fee went back stays closed", async () => {
		const { key, runId } = await expiredRun({
			entryFee: { amount: 5, currency: "gems" },
		});
		await sendPoint(key, 60);
		expect(await statusOf(runId)).toBe("expired");
	});
});

describe("played seconds", () => {
	test("playtime adds the seconds, AFK included, to the active run only", async () => {
		const userId = await join(A);
		const { offerIds, contractId } = await seed({ category: "job" });
		const legacy = await ContractRunModel.create({
			acceptedAt: new Date(Date.now() - DAY),
			contractId,
			status: "abandoned",
			userId,
		});
		const accepted = await emit("contracts.accept", { offerId: offerIds[0] });
		const { runId } = result<{ runId: string }>(accepted);
		sim.counter(A, "playtime:red", 10);
		sim.counter(A, "playtime:afk", 4);
		sim.flushCounters(A);
		await sim.flush();
		const run = await ContractRunModel.findById(runId).lean();
		expect(run?.playedSeconds).toBe(10);
		const other = await ContractRunModel.findById(legacy._id).lean();
		expect(other?.playedSeconds).toBeUndefined();
	});
});

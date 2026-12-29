// Taking a job, side contract or class contract from the contracts hub: the
// same `contracts.accept` handler and gates as in game. Abuse cases: a
// visitor, two takes at once by one player, two players for the last copy, a
// player under the level, rank or side contract cap, an offer that is gone.
// Plus the class contract ladder seed that puts class contracts on the board.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { HubTakeResultSchema } from "@hype/contracts/contracts-hub";
import {
	CONTRACTS_CONFIG_KEY,
	ContractModel,
	ContractOfferModel,
	ContractRunModel,
	ContractsConfigModel,
	ContractTaskModel,
	LawModuleModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { player, seedContract } from "../../testing/contracts-hub-fixtures";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { hubHarness } from "../../testing/hub-harness";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
const { card, codeOf, hubOf, send } = await hubHarness();
const { seedRankContractsJob } = await import("../../jobs/pkg-progression");
const { RANK_CONTRACTS } = await import(
	"../../services/game/challenges-contracts/rank-contracts-data"
);

setDefaultTimeout(60_000);

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
});

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const take = (
	contractId: unknown,
	user: mongoose.Types.ObjectId | null,
	body: Record<string, unknown> = {}
) => send("POST", `/hub/contracts/${String(contractId)}/take`, user, body);

const errorOf = async (res: Response) =>
	((await res.json()) as { error: { code: string; message: string } }).error;

/** `n` finished job runs: what the S Class rank asks for. */
async function finishedJobs(
	owner: { steamId: string; userId: mongoose.Types.ObjectId },
	n: number
) {
	const contractId = new mongoose.Types.ObjectId();
	await ContractRunModel.insertMany(
		Array.from({ length: n }, () => ({
			acceptedAt: new Date(Date.now() - 7_200_000),
			category: "job",
			completedAt: new Date(Date.now() - 3_600_000),
			contractId,
			rewardedAt: new Date(Date.now() - 3_600_000),
			status: "rewarded",
			steamId: owner.steamId,
			userId: owner.userId,
		}))
	);
}

describe("POST /hub/contracts/:id/take", () => {
	test("a player takes a job: the run is on the clock, one copy leaves the board", async () => {
		const me = await player(0);
		const job = await seedContract("Street Sweeper", { category: "job" }, 2);
		const before = await hubOf(await send("GET", "/hub", me.userId));
		expect(card(before.contracts, String(job.contractId))?.status).toBe(
			"offered"
		);

		const res = await take(job.contractId, me.userId);
		expect(res.status).toBe(200);
		const body = HubTakeResultSchema.parse(await res.json());
		expect(body.name).toBe("Street Sweeper");
		const run = card(body.hub.contracts, body.runId);
		expect(run).toMatchObject({
			kind: "job",
			name: "Street Sweeper",
			status: "active",
		});
		// The game hands back the deadline in whole seconds.
		expect(
			Math.floor(new Date(run?.deadline ?? 0).getTime() / 1000) * 1000
		).toBe(new Date(body.deadline).getTime());
		expect(new Date(body.deadline).getTime() - Date.now()).toBeGreaterThan(
			86_000_000
		);
		expect(run?.tasks).toHaveLength(1);
		expect(await ContractOfferModel.countDocuments()).toBe(1);
		const stored = await ContractRunModel.findById(body.runId).lean();
		expect(stored).toMatchObject({
			category: "job",
			status: "active",
			steamId: me.steamId,
		});
		expect(await ContractTaskModel.countDocuments({ runId: stored?._id })).toBe(
			1
		);
		expect(await LedgerEntryModel.countDocuments()).toBe(0);

		const again = await take(job.contractId, me.userId);
		expect(again.status).toBe(409);
		expect(await errorOf(again)).toEqual({
			code: "ALREADY_HELD",
			message:
				"You already have this contract. Finish and claim it, or drop it, to take it again.",
		});
		expect(await ContractOfferModel.countDocuments()).toBe(1);
	});

	test("a visitor cannot take, a player without a game profile is told how", async () => {
		const job = await seedContract("Street Sweeper", { category: "job" });
		expect((await take(job.contractId, null)).status).toBe(401);
		const res = await take(job.contractId, new mongoose.Types.ObjectId());
		expect(res.status).toBe(404);
		expect(await codeOf(res)).toBe("PROFILE_NOT_FOUND");
		expect(await ContractOfferModel.countDocuments()).toBe(1);
	});

	test("two takes at once with one place start one run", async () => {
		await ContractsConfigModel.create({
			key: CONTRACTS_CONFIG_KEY,
			places: 1,
			placesPlus: 1,
		});
		const me = await player(0);
		const job = await seedContract("Street Sweeper", { category: "job" }, 3);
		const side = await seedContract("Quick Cap", { category: "side" }, 3);
		const [a, b] = await Promise.all([
			take(job.contractId, me.userId),
			take(side.contractId, me.userId),
		]);
		expect([a.status, b.status].sort()).toEqual([200, 409]);
		expect(await codeOf(a.status === 409 ? a : b)).toBe("ALREADY_ACTIVE");
		expect(await ContractRunModel.countDocuments({ userId: me.userId })).toBe(
			1
		);
		expect(await ContractOfferModel.countDocuments()).toBe(5);
	});

	test("two takes at once for the last place start one run (#1858)", async () => {
		await ContractsConfigModel.create({
			key: CONTRACTS_CONFIG_KEY,
			places: 3,
			placesPlus: 5,
		});
		const me = await player(0);
		// One after another: they share the reward items the first one makes.
		const one = await seedContract("Street Sweeper", { category: "job" });
		const two = await seedContract("Night Shift", { category: "job" });
		const three = await seedContract("Cart Duty", { category: "job" });
		const four = await seedContract("Quick Cap", { category: "side" });
		expect((await take(one.contractId, me.userId)).status).toBe(200);
		expect((await take(two.contractId, me.userId)).status).toBe(200);
		const [a, b] = await Promise.all([
			take(three.contractId, me.userId),
			take(four.contractId, me.userId),
		]);
		expect([a.status, b.status].sort()).toEqual([200, 409]);
		expect(await errorOf(a.status === 409 ? a : b)).toEqual({
			code: "ALREADY_ACTIVE",
			message:
				"All 3 of your contract places are taken. Finish or drop one first.",
		});
		expect(await ContractRunModel.countDocuments({ userId: me.userId })).toBe(
			3
		);
		const hub = await hubOf(await send("GET", "/hub", me.userId));
		expect(hub.places).toEqual({ max: 3, plusMax: 5 });
		expect(hub.contracts.filter((c) => c.status === "active")).toHaveLength(3);
	});

	test("the last copy goes to one player, the other is told it is gone", async () => {
		const one = await player(0);
		const two = await player(0);
		const job = await seedContract("Street Sweeper", { category: "job" }, 1);
		const [a, b] = await Promise.all([
			take(job.contractId, one.userId),
			take(job.contractId, two.userId),
		]);
		expect([a.status, b.status].sort()).toEqual([200, 409]);
		expect(await errorOf(a.status === 409 ? a : b)).toEqual({
			code: "OFFER_GONE",
			message:
				"Every copy of this contract has been taken. The Contract market restocks at 00:00 UTC.",
		});
		expect(await ContractRunModel.countDocuments()).toBe(1);
		expect(await ContractOfferModel.countDocuments()).toBe(0);
		const hub = await hubOf(await send("GET", "/hub", two.userId));
		expect(card(hub.contracts, String(job.contractId))).toBeUndefined();
	});

	test("an expired offer or an unknown contract cannot be taken", async () => {
		const me = await player(0);
		const job = await seedContract("Street Sweeper", { category: "job" });
		await ContractOfferModel.updateMany(
			{},
			{ $set: { expiresAt: new Date(Date.now() - 1000) } }
		);
		const expired = await take(job.contractId, me.userId);
		expect(expired.status).toBe(409);
		expect(await codeOf(expired)).toBe("OFFER_GONE");
		const unknown = await take(new mongoose.Types.ObjectId(), me.userId);
		expect(unknown.status).toBe(409);
		expect(await codeOf(unknown)).toBe("OFFER_GONE");
		expect((await take("not-an-id", me.userId)).status).toBe(400);
		expect(await ContractRunModel.countDocuments()).toBe(0);
	});

	test("the level gate refuses with the reason the locked card shows", async () => {
		const me = await player(0, 0);
		const job = await seedContract("Bank Job", {
			category: "job",
			minLevel: 50,
		});
		const hub = await hubOf(await send("GET", "/hub", me.userId));
		expect(card(hub.contracts, String(job.contractId))).toMatchObject({
			lockedReason: "Needs level 50. You are level 1.",
			lockNeeds: [{ by: "level", have: 1, need: 50 }],
			status: "locked",
		});
		const res = await take(job.contractId, me.userId);
		expect(res.status).toBe(409);
		expect(await codeOf(res)).toBe("LEVEL_REQUIRED");
		expect(await ContractOfferModel.countDocuments()).toBe(1);
	});

	test("a player job that is not live is off the board and cannot be taken", async () => {
		const me = await player(0);
		const job = await seedContract("Medic", { category: "job" });
		await ContractModel.updateOne(
			{ _id: job.contractId },
			{ $set: { kind: "player" } }
		);
		const hub = await hubOf(await send("GET", "/hub", me.userId));
		expect(card(hub.contracts, String(job.contractId))).toBeUndefined();
		const res = await take(job.contractId, me.userId);
		expect(res.status).toBe(409);
		expect(await errorOf(res)).toEqual({
			code: "CONTRACT_DISABLED",
			message: "This contract is no longer on the Contract market.",
		});
		expect(await ContractRunModel.countDocuments()).toBe(0);
		expect(await ContractOfferModel.countDocuments()).toBe(1);
	});

	test("a class contract is locked by its rank until the rank below is done", async () => {
		const me = await player(0, 25_000);
		const rankS = await seedContract("Rank S", {
			category: "class",
			tier: "s",
		});
		const locked = card(
			(await hubOf(await send("GET", "/hub", me.userId))).contracts,
			String(rankS.contractId)
		);
		expect(locked?.status).toBe("locked");
		expect(locked?.lockedReason).toStartWith("Finish 10 ");
		expect(locked?.lockNeeds).toContainEqual({ by: "job", have: 0, need: 10 });
		const refused = await take(rankS.contractId, me.userId);
		expect(refused.status).toBe(409);
		expect(await errorOf(refused)).toEqual({
			code: "RANK_LOCKED",
			message: locked?.lockedReason as string,
		});

		await finishedJobs(me, 10);
		const open = card(
			(await hubOf(await send("GET", "/hub", me.userId))).contracts,
			String(rankS.contractId)
		);
		expect(open).toMatchObject({ lockedReason: null, status: "offered" });
		expect(open?.lockNeeds).toBeUndefined();
		const res = await take(rankS.contractId, me.userId);
		expect(res.status).toBe(200);
		const body = HubTakeResultSchema.parse(await res.json());
		expect(card(body.hub.contracts, body.runId)).toMatchObject({
			kind: "class",
			status: "active",
			tier: "s",
		});
	});

	test("side contracts stop at the daily cap, with when it resets", async () => {
		const me = await player(0);
		const side = await seedContract("Quick Cap", { category: "side" }, 2);
		await ContractsConfigModel.create({
			key: CONTRACTS_CONFIG_KEY,
			sidePerDay: 1,
		});
		const res = await take(side.contractId, me.userId);
		expect(res.status).toBe(200);
		const body = HubTakeResultSchema.parse(await res.json());
		expect(body.hub.side).toEqual({ perDay: 1, today: 1 });
		expect(card(body.hub.contracts, body.runId)?.kind).toBe("side");
		// The one they hold is not on offer to them.
		expect(card(body.hub.contracts, String(side.contractId))).toBeUndefined();

		await ContractRunModel.updateOne(
			{ _id: body.runId },
			{ $set: { status: "abandoned" } }
		);
		const hub = await hubOf(await send("GET", "/hub", me.userId));
		expect(card(hub.contracts, String(side.contractId))).toMatchObject({
			lockedReason:
				"You have started 1 of 1 side contracts today. The count starts again at 00:00 UTC.",
			status: "locked",
		});
		const capped = await take(side.contractId, me.userId);
		expect(capped.status).toBe(409);
		expect(await errorOf(capped)).toEqual({
			code: "SIDE_LIMIT",
			message:
				"You have used all of today's side contracts. The count starts again at 00:00 UTC.",
		});
		expect(await ContractOfferModel.countDocuments()).toBe(1);
	});
});

describe("taking a contract with an entry fee (#214)", () => {
	const fee = { amount: 500, currency: "credits" };
	const credits = async (userId: mongoose.Types.ObjectId) =>
		(await ProfileModel.findOne({ userId }).lean())?.credits;

	test("the price is on the card and charged once, also on a double press", async () => {
		const me = await player(2000);
		const job = await seedContract("Bank Job", { entryFee: fee }, 3);
		const hub = await hubOf(await send("GET", "/hub", me.userId));
		expect(card(hub.contracts, String(job.contractId))?.entryFee).toEqual({
			amount: 500,
			currency: "credits",
		});
		const [a, b] = await Promise.all([
			take(job.contractId, me.userId, { fee }),
			take(job.contractId, me.userId, { fee }),
		]);
		expect([a.status, b.status].sort()).toEqual([200, 409]);
		expect(await codeOf(a.status === 409 ? a : b)).toBe("ALREADY_HELD");
		const ok = a.status === 200 ? a : b;
		const body = HubTakeResultSchema.parse(await ok.json());
		expect(card(body.hub.contracts, body.runId)?.entryFee).toEqual({
			amount: 500,
			currency: "credits",
		});
		expect(await credits(me.userId)).toBe(1500);
		expect(
			await LedgerEntryModel.countDocuments({
				reason: "site:contracts.entryFee",
			})
		).toBe(1);
	});

	test("an unconfirmed or old price, and too few credits, start nothing", async () => {
		const me = await player(499);
		const job = await seedContract("Bank Job", { entryFee: fee });
		const code = async (body: Record<string, unknown>) => {
			const res = await take(job.contractId, me.userId, body);
			expect(res.status).toBe(409);
			return (await errorOf(res)).code;
		};
		expect(await code({})).toBe("FEE_UNCONFIRMED");
		expect(await code({ fee: { ...fee, amount: 100 } })).toBe("FEE_CHANGED");
		const poor = await take(job.contractId, me.userId, { fee });
		expect(poor.status).toBe(409);
		expect(await errorOf(poor)).toMatchObject({
			code: "INSUFFICIENT_FUNDS",
			message:
				"You do not have enough credits for the entry fee of this contract.",
		});
		expect(await credits(me.userId)).toBe(499);
		expect(await ContractRunModel.countDocuments()).toBe(0);
		expect(await ContractOfferModel.countDocuments()).toBe(1);
		expect(await LedgerEntryModel.countDocuments()).toBe(0);
	});
});

describe("job seed-rank-contracts", () => {
	const ctx = () => ({
		alert: async () => {
			// Nothing to alert in this test.
		},
		log: () => {
			// Quiet.
		},
		name: "seed-rank-contracts",
		signal: new AbortController().signal,
		startedAt: new Date(),
		trigger: "manual" as const,
	});

	const ladderNeeds = async () => {
		await StoreItemModel.insertMany([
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
		const codes = [
			...new Set(RANK_CONTRACTS.flatMap((c) => c.tasks.map((t) => t.module))),
		];
		await LawModuleModel.insertMany(codes.map((code) => ({ code })));
	};

	test("waits for what the database lacks, then seeds and stocks the ladder once", async () => {
		const early = (await seedRankContractsJob.run(ctx())) as {
			created: string[];
			done: boolean;
			skipped: unknown[];
		};
		expect(early.created).toEqual([]);
		expect(early.done).toBe(false);
		expect(early.skipped).toHaveLength(RANK_CONTRACTS.length);

		await ladderNeeds();
		const first = (await seedRankContractsJob.run(ctx())) as {
			created: string[];
			done: boolean;
			stocked: number;
		};
		expect(first.created).toHaveLength(RANK_CONTRACTS.length);
		expect(first.done).toBe(true);
		// S Class contracts are stocked at 100%: 10 copies each.
		expect(first.stocked).toBeGreaterThanOrEqual(20);

		const visitor = await hubOf(await send("GET", "/hub", null));
		const sClass = visitor.contracts.filter(
			(c) => c.kind === "class" && c.tier === "s"
		);
		expect(sClass).toHaveLength(2);
		expect(sClass.every((c) => c.status === "offered")).toBe(true);

		const offers = await ContractOfferModel.countDocuments();
		const again = await seedRankContractsJob.run(ctx());
		expect(again).toEqual({ done: true, stocked: 0 });
		expect(await ContractOfferModel.countDocuments()).toBe(offers);
	});
});

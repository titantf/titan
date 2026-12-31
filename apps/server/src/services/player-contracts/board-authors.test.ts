// The board locks the jobs of many authors with the reads of one (#3182), and
// says of each job what the accept says of it alone, also in a transaction.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	spyOn,
	test,
} from "bun:test";

import {
	BanModel,
	ContractRunModel,
	mongoose,
	PlayerContractModel,
	PlayerContractPayoutModel,
	TradeBanModel,
	UserModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { jobBy } from "../../testing/contracts-hub-fixtures";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { allStepsDuring, timesOf } from "../game/testing/steps";
import { transferBlocked } from "../market/transfer-guard";
import { payoutsAndHeld } from "./author-payouts";
import { boardJobLocks } from "./board";
import { takeBlockers } from "./game";
import { standingOf } from "./gates";
import { DAY, makeProfile } from "./test-helpers";

setDefaultTimeout(60_000);

type Player = Awaited<ReturnType<typeof makeProfile>>;

beforeAll(async () => {
	await setupGameTests([
		"ContractRun",
		"PlayerContract",
		"PlayerContractPayout",
		"TradeBan",
	]);
}, 120_000);

beforeEach(clearGameDb);

const paidBy = (author: Player, player: Player, times: number, daysAgo = 1) =>
	PlayerContractPayoutModel.insertMany(
		Array.from({ length: times }, () => ({
			authorId: author.userId,
			cents: 100,
			completerId: player.userId,
			completerSteamId: player.steamId,
			paidAt: new Date(Date.now() - daysAgo * DAY),
			playerContractId: new mongoose.Types.ObjectId(),
			runId: new mongoose.Types.ObjectId(),
		}))
	);

const hold = (
	contractId: mongoose.Types.ObjectId,
	player: Player,
	status: "abandoned" | "active" | "complete" = "active"
) =>
	ContractRunModel.create({
		acceptedAt: new Date(),
		contractId,
		status,
		userId: player.userId,
	});

const siteBan = (steamId: string, endsInDays: number) =>
	BanModel.create({
		createdAt: new Date(Date.now() - 2 * DAY),
		expiresAt: new Date(Date.now() + endsInDays * DAY),
		lengthSeconds: 3600,
		permanent: false,
		reason: "Cheating",
		steamId,
	});

const tradeBan = (who: Player) =>
	TradeBanModel.create({
		createdAt: new Date(),
		issuedById: new mongoose.Types.ObjectId(),
		reason: "Scam",
		steamId: who.steamId,
		userId: who.userId,
	});

const userRow = (who: Player, fields: Record<string, unknown>) =>
	UserModel.collection.insertOne({
		_id: who.userId,
		createdAt: new Date(Date.now() - 30 * DAY),
		email: `${who.steamId}@steam.invalid`,
		name: "Author",
		steamId: who.steamId,
		updatedAt: new Date(),
		...fields,
	});

type Setup = (
	author: Player,
	player: Player,
	job: { contractId: mongoose.Types.ObjectId }
) => Promise<unknown>;

/** What an author's job answers (code), and what makes it so. */
const CASES: Record<string, { code: string; setup?: Setup }> = {
	banLapsed: { code: "", setup: (author) => siteBan(author.steamId, -1) },
	banned: {
		code: "AUTHOR_BLOCKED",
		setup: (author) => siteBan(author.steamId, 1),
	},
	bannedOnUser: {
		code: "AUTHOR_BLOCKED",
		setup: (author) => userRow(author, { banned: true }),
	},
	// The job knows another SteamID than the account has now.
	bannedOtherSteamId: {
		code: "AUTHOR_BLOCKED",
		setup: async (author) => {
			const steamId = "76561198000007777";
			await userRow(author, { steamId });
			await siteBan(steamId, 1);
		},
	},
	dropped: {
		code: "",
		setup: async (author, player) => {
			await paidBy(author, player, 2);
			const other = await jobBy(author);
			await hold(other.contractId, player, "abandoned");
		},
	},
	held: {
		code: "AUTHOR_PAYOUT_LIMIT",
		setup: async (author, player) => {
			await paidBy(author, player, 1);
			for (const status of ["active", "complete"] as const) {
				// biome-ignore lint/performance/noAwaitInLoops: one job after the other
				const other = await jobBy(author);
				await hold(other.contractId, player, status);
			}
		},
	},
	heldSettled: {
		code: "",
		setup: async (author, player) => {
			await paidBy(author, player, 2);
			const other = await jobBy(author, undefined, { settledAt: new Date() });
			await hold(other.contractId, player);
		},
	},
	never: { code: "" },
	paidLongAgo: {
		code: "",
		setup: (author, player) => paidBy(author, player, 3, 8),
	},
	paidThreeTimes: {
		code: "AUTHOR_PAYOUT_LIMIT",
		setup: (author, player) => paidBy(author, player, 3),
	},
	paidTwice: { code: "", setup: (author, player) => paidBy(author, player, 2) },
	taken: {
		code: "ALREADY_TAKEN",
		setup: (_author, player, job) => hold(job.contractId, player, "abandoned"),
	},
	tradeBanned: { code: "AUTHOR_BLOCKED", setup: tradeBan },
};

async function makeCase(
	name: string,
	{ code, setup }: (typeof CASES)[string],
	player: Player
) {
	const author = await makeProfile();
	const job = await jobBy(author);
	await setup?.(author, player, job);
	return { author, code, job, name };
}

async function board(player: Player) {
	const made: Awaited<ReturnType<typeof makeCase>>[] = [];
	for (const [name, one] of Object.entries(CASES)) {
		// biome-ignore lint/performance/noAwaitInLoops: one author after the other
		made.push(await makeCase(name, one, player));
	}
	return made;
}

describe("the jobs of many authors on the board", () => {
	test("each is locked with the words of the accept, for its own author", async () => {
		const player = await makeProfile();
		const other = await makeProfile();
		const cases = await board(player);
		await paidBy(cases[0]?.author ?? player, other, 3);
		const now = new Date();
		const ids = cases.map(({ job }) => job.contractId);
		const locks = await boardJobLocks(ids, player.userId, now);
		const known = await boardJobLocks(ids, player.userId, now, {
			steamId: player.steamId,
		});
		expect(known).toEqual(locks);
		expect(locks.size).toBe(cases.length);

		for (const { code, job, name } of cases) {
			// biome-ignore lint/performance/noAwaitInLoops: one job after the other
			const alone = await takeBlockers(job, player, now);
			const inside = await withTransaction((session) =>
				takeBlockers(job, player, now, session)
			);
			expect({ code: alone.code, name }).toEqual({ code, name });
			expect(inside).toEqual(alone);
			expect({ lock: locks.get(String(job.contractId)), name }).toEqual({
				lock: alone.reasons[0] ?? null,
				name,
			});
		}
	});

	test("counts payouts and held jobs per author, 0 for one without any", async () => {
		const player = await makeProfile();
		const cases = await board(player);
		const now = new Date();
		const ids = cases.map(({ author }) => author.userId);
		const counts = await payoutsAndHeld(ids, player.userId, now);
		expect(
			Object.fromEntries(
				cases.map(({ author, name }) => [
					name,
					counts.get(String(author.userId)),
				])
			)
		).toEqual({
			banLapsed: 0,
			banned: 0,
			bannedOnUser: 0,
			bannedOtherSteamId: 0,
			dropped: 2,
			held: 3,
			heldSettled: 2,
			never: 0,
			paidLongAgo: 0,
			paidThreeTimes: 3,
			paidTwice: 2,
			taken: 0,
			tradeBanned: 0,
		});
		const inside = await withTransaction((session) =>
			payoutsAndHeld(ids, player.userId, now, session)
		);
		expect(inside).toEqual(counts);
		expect(await payoutsAndHeld([], player.userId, now)).toEqual(new Map());
	});

	test("makes as many reads for eight authors as for one", async () => {
		const player = await makeProfile();
		const ids: mongoose.Types.ObjectId[] = [];
		for (let i = 0; i < 8; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one author after the other
			const author = await makeProfile();
			await paidBy(author, player, 1);
			ids.push((await jobBy(author)).contractId);
		}
		const readsOf = async (contractIds: mongoose.Types.ObjectId[]) =>
			(
				await allStepsDuring(() =>
					boardJobLocks(contractIds, player.userId, new Date(), {
						steamId: player.steamId,
					})
				)
			).sort();
		const one = await readsOf(ids.slice(0, 1));
		const eight = await readsOf(ids);
		expect(eight).toEqual(one);
		const payouts = PlayerContractPayoutModel.collection.name;
		expect(timesOf(eight, `${payouts}.find`)).toBe(1);
		const jobs = PlayerContractModel.collection.name;
		expect(timesOf(eight, `${jobs}.find`)).toBe(2);
	});
});

describe("a ban read with another SteamID", () => {
	test("does not count for the player, theirs does", async () => {
		const player = await makeProfile();
		const now = new Date();
		const stale = "76561198000008888";
		await siteBan(stale, 1);
		const before = await standingOf(player.userId, now, undefined, stale);
		expect(before?.banned).toBe(false);
		await siteBan(player.steamId, 1);
		for (const steamId of [undefined, stale, player.steamId]) {
			// biome-ignore lint/performance/noAwaitInLoops: one case after the other
			const s = await standingOf(player.userId, now, undefined, steamId);
			expect(s?.banned).toBe(true);
		}
	});
});

describe("the reads of a blocked transfer", () => {
	test("go at once, but one by one in a transaction", async () => {
		const parties = [await makeProfile(), await makeProfile()];
		const [, blocked] = parties;
		await tradeBan(blocked as Player);
		const spies = [
			spyOn(UserModel, "find"),
			spyOn(BanModel, "find"),
			spyOn(TradeBanModel, "find"),
		];
		const started = async (session?: mongoose.ClientSession) => {
			for (const spy of spies) {
				spy.mockClear();
			}
			const going = transferBlocked(parties, new Date(), session);
			const atOnce = spies.map((spy) => spy.mock.calls.length);
			expect(await going).toEqual([false, true]);
			expect(spies.map((spy) => spy.mock.calls.length)).toEqual([1, 1, 1]);
			return atOnce;
		};
		try {
			expect(await started()).toEqual([1, 1, 1]);
			await mongoose.connection.transaction(async (session) => {
				expect(await started(session)).toEqual([1, 0, 0]);
				// A caller that hands no session on is in the transaction too.
				expect(await started()).toEqual([1, 0, 0]);
			});
		} finally {
			for (const spy of spies) {
				spy.mockRestore();
			}
		}
	});
});

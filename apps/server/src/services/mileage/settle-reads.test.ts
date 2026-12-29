// bun test apps/server/src/services/mileage/settle-reads.test.ts
// What the hourly Mileage job reads (#326, #1459): a page of players who have
// nothing to get is five reads together, not five for each of them, and whoever
// has something open is still paid, once.
// Requires the local replica set.
import { afterAll, beforeAll, beforeEach, expect, spyOn, test } from "bun:test";
import { MILEAGE } from "@hype/contracts/mileage";
import {
	BanModel,
	GamePlaytimeDayModel,
	LegacyVeteranModel,
	MileageBalanceModel,
	MileageEntryModel,
	mongoose,
	ProfileModel,
	UserModel,
} from "@hype/db";

import { testDatabaseUrl } from "../../testing/db";
import {
	expectIndexed,
	profiledReads,
	readsOn,
} from "../../testing/plan-checks";
import type { ProfiledOp } from "../../testing/profiler";
import { type MileagePlayer, settleMileage, settlePlayedDays } from "./settle";

const NOW = new Date("2027-02-10T12:00:00.000Z");
const DAYS = ["2027-02-07", "2027-02-08", "2027-02-09"];
const TODAY = "2027-02-10";
const NOBODY = { failed: 0, paid: 0, points: 0 };
/** One page of the job. */
const PLAYERS = 60;
/** The days, the profile, the account, the old roster and the ledger. */
const READS = 5;
/** MongoDB may leave a read out of its profile: a miss is measured again. */
const MEASURE_AGAIN = { retry: 2 };

const MODELS = [
	BanModel,
	GamePlaytimeDayModel,
	LegacyVeteranModel,
	MileageBalanceModel,
	MileageEntryModel,
	ProfileModel,
	UserModel,
];

const players: MileagePlayer[] = Array.from({ length: PLAYERS }, (_, i) => ({
	steamId: String(76_561_198_300_000_000n + BigInt(i)),
	userId: new mongoose.Types.ObjectId(),
}));

const playerAt = (i: number): MileagePlayer => {
	const player = players[i];
	if (!player) {
		throw new Error(`no player ${i}`);
	}
	return player;
};

const bucket = (steamId: string, day: string) => ({
	afk: 0,
	day,
	expiresAt: new Date("2099-01-01T00:00:00.000Z"),
	red: MILEAGE.dayMinutes * 60,
	steamId,
	total: MILEAGE.dayMinutes * 60,
});

beforeAll(async () => {
	// A profiled suite has a database of its own (testing/db.ts).
	await mongoose.connect(testDatabaseUrl("mileage_reads"), {
		autoIndex: false,
	});
	await Promise.all(
		MODELS.map((model) =>
			model.createCollection().then(() => model.syncIndexes())
		)
	);
}, 120_000);

afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
}, 60_000);

/** Everybody played on `DAYS`, has no join date yet, and is paid. */
beforeEach(async () => {
	await Promise.all(MODELS.map((model) => model.collection.deleteMany({})));
	await Promise.all([
		ProfileModel.collection.insertMany(
			players.map((player, i) => ({ name: `p${i}`, ...player }))
		),
		UserModel.collection.insertMany(
			players.map(({ steamId, userId }, i) => ({
				_id: userId,
				email: `${i}@steam.invalid`,
				name: `p${i}`,
				steamId,
			}))
		),
		GamePlaytimeDayModel.collection.insertMany(
			players.flatMap(({ steamId }) => DAYS.map((day) => bucket(steamId, day)))
		),
	]);
	const { paid } = await settlePlayedDays(NOW);
	if (paid !== PLAYERS) {
		throw new Error(`the setup paid ${paid} of ${PLAYERS} players`);
	}
}, 60_000);

const allReads = (ops: ProfiledOp[]): number =>
	MODELS.reduce(
		(sum, model) => sum + readsOn(ops, model.collection.name).length,
		0
	);

test(
	"a run with nothing to pay reads once per page, not once per player",
	async () => {
		const before = await profiledReads(async () => {
			for (const player of players) {
				// biome-ignore lint/performance/noAwaitInLoops: one by one, as the job did it before
				expect(await settleMileage(player, NOW)).toBe(0);
			}
		});
		const after = await profiledReads(async () => {
			expect(await settlePlayedDays(NOW)).toEqual(NOBODY);
		});

		// Five each. The profiler may miss a few of 300, never a whole fifth.
		expect(allReads(before)).toBeGreaterThan(PLAYERS * (READS - 1));
		expect(allReads(after)).toBe(READS);
		const buckets = PLAYERS * DAYS.length;
		expectIndexed(after, GamePlaytimeDayModel.collection.name, buckets);
		expectIndexed(after, ProfileModel.collection.name, PLAYERS);
		expectIndexed(after, UserModel.collection.name, PLAYERS);
		expectIndexed(after, LegacyVeteranModel.collection.name, 0);
		// Which days are paid comes from the index alone.
		expectIndexed(after, MileageEntryModel.collection.name, 0);
	},
	MEASURE_AGAIN
);

test("only the players with a new day are settled and paid, once", async () => {
	const news = [playerAt(3), playerAt(41)];
	await GamePlaytimeDayModel.collection.insertMany(
		news.map(({ steamId }) => bucket(steamId, TODAY))
	);
	expect(await settlePlayedDays(NOW)).toEqual({
		failed: 0,
		paid: news.length,
		points: news.length * MILEAGE.dayPoints,
	});
	expect(await settlePlayedDays(NOW)).toEqual(NOBODY);
	expect(await MileageEntryModel.countDocuments({ day: TODAY })).toBe(
		news.length
	);
});

test("an anniversary is found from each place that knows a join date", async () => {
	const joined = new Date("2020-02-05T18:00:00.000Z");
	const [profile, account, roster] = [playerAt(0), playerAt(1), playerAt(2)];
	await ProfileModel.collection.updateOne(
		{ userId: profile.userId },
		{ $set: { joinedAt: joined } }
	);
	await UserModel.collection.updateOne(
		{ _id: account.userId },
		{ $set: { createdAt: joined } }
	);
	await LegacyVeteranModel.collection.insertOne({
		joinedAt: joined,
		legacyId: 1,
		steamId: roster.steamId,
	});
	expect(await settlePlayedDays(NOW)).toEqual({
		failed: 0,
		paid: 3,
		points: 3 * 7 * MILEAGE.anniversaryPerYear,
	});
	const paid = await MileageEntryModel.distinct("steamId", {
		key: "anniversary:2027",
	});
	expect(paid.sort()).toEqual(
		[profile, account, roster].map((player) => player.steamId)
	);
	expect(await settlePlayedDays(NOW)).toEqual(NOBODY);
});

test("when the page's reads fail, its players are settled one by one", async () => {
	await GamePlaytimeDayModel.collection.insertOne(
		bucket(playerAt(7).steamId, TODAY)
	);
	const reads = spyOn(GamePlaytimeDayModel, "find").mockImplementationOnce(
		() => {
			throw new Error("no answer");
		}
	);
	try {
		expect(await settlePlayedDays(NOW)).toEqual({
			failed: 0,
			paid: 1,
			points: MILEAGE.dayPoints,
		});
		expect(reads).toHaveBeenCalledTimes(1 + PLAYERS);
	} finally {
		reads.mockRestore();
	}
});

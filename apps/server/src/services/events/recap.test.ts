// The recap of an ended event against a real database: who finished its pack,
// counted once for all visits, with the players' names read each time.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	ChallengeModel,
	ChallengeSetModel,
	mongoose,
	ProfileModel,
	UserChallengeModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { clearCache } from "../stats/cache";
import { FINISHERS_CACHE_PREFIX, packRecap } from "./recap";

setDefaultTimeout(60_000);

const { ObjectId } = mongoose.Types;

async function pack() {
	const set = await ChallengeSetModel.create({
		categoryId: new ObjectId(),
		enabled: true,
		name: "New Year",
		rewardRequirement: 0,
	});
	const goals = await ChallengeModel.insertMany(
		["One", "Two"].map((name) => ({
			lawModuleId: new ObjectId(),
			name,
			points: 5,
			setId: set._id,
		}))
	);
	return { goalIds: goals.map((goal) => goal._id), setId: set._id };
}

let seq = 0;
/** A player who finished `goalIds` at `minute`. */
async function finisher(
	{ setId }: Awaited<ReturnType<typeof pack>>,
	goalIds: mongoose.Types.ObjectId[],
	minute: number
) {
	seq += 1;
	const userId = new ObjectId();
	const steamId = String(76_561_198_700_000_000n + BigInt(seq));
	await ProfileModel.create({ name: `player-${seq}`, steamId, userId });
	await UserChallengeModel.insertMany(
		goalIds.map((challengeId) => ({
			challengeId,
			completedAt: new Date(Date.UTC(2027, 0, 1, 0, minute)),
			progress: 1,
			setId,
			status: "completed",
			steamId,
			userId,
		}))
	);
	return String(userId);
}

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
});

beforeEach(async () => {
	await clearTestDatabase();
	clearCache(FINISHERS_CACHE_PREFIX);
});

afterAll(async () => {
	clearCache(FINISHERS_CACHE_PREFIX);
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("the recap of a pack", () => {
	test("the players who finished all of it, first to finish first", async () => {
		const made = await pack();
		const second = await finisher(made, made.goalIds, 9);
		const first = await finisher(made, made.goalIds, 4);
		await finisher(made, made.goalIds.slice(0, 1), 1);
		const recap = await packRecap(made.setId);
		expect(recap.finished).toBe(2);
		expect(recap.finishers.map((p) => p.userId)).toEqual([first, second]);
	});

	test("visits share one count, and a new name shows at once", async () => {
		const made = await pack();
		const userId = await finisher(made, made.goalIds, 4);
		await packRecap(made.setId);
		await finisher(made, made.goalIds, 9);
		await ProfileModel.updateOne({ userId }, { $set: { name: "Renamed" } });

		const again = await packRecap(made.setId);
		expect(again.finished).toBe(1);
		expect(again.finishers.map((p) => p.name)).toEqual(["Renamed"]);

		clearCache(FINISHERS_CACHE_PREFIX);
		expect((await packRecap(made.setId)).finished).toBe(2);
	});

	test("a pack nobody finished, and one that is gone", async () => {
		const made = await pack();
		const nobody = { finished: 0, finishers: [] };
		expect(await packRecap(made.setId)).toEqual(nobody);
		expect(await packRecap(new ObjectId())).toEqual(nobody);
	});
});

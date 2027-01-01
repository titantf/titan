// Campaign contracts with an event code (titantf/titan#6570): who has one gets
// the steps that staff add to it later; nobody else gets any of it.
import {
	afterAll,
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	GamePresenceModel,
	mongoose,
	UserChallengeModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { disableSet, redeemEventCode } from "./activation";
import { startLiveSets } from "./auto-start";

setDefaultTimeout(60_000);

const NOW = new Date();
const BEFORE = new Date(NOW.getTime() - 3_600_000);

let players = 0;

/** A player with an open session on a game server. */
async function playerOnline() {
	players += 1;
	const player = {
		steamId: String(76_561_198_100_000_000n + BigInt(players)),
		userId: new mongoose.Types.ObjectId(),
	};
	await GamePresenceModel.create({
		...player,
		endedAt: null,
		installId: "install-1",
		lastSeenAt: NOW,
		serverId: new mongoose.Types.ObjectId(),
		sessionId: `install-1:${players}`,
		startedAt: BEFORE,
	});
	return player;
}

const addStep = (setId: mongoose.Types.ObjectId, name: string) =>
	ChallengeModel.create({ name, points: 10, setId, unlockAt: BEFORE });

async function contractWithCode(code: string) {
	const category = await ChallengeCategoryModel.create({
		enabled: true,
		name: "Community events",
	});
	const set = await ChallengeSetModel.create({
		categoryId: category._id,
		code,
		enabled: true,
		name: "Party",
		unlockAt: BEFORE,
	});
	await addStep(set._id, "First step");
	return set._id;
}

/** In the order of the steps: the ids of the rows come from two makers. */
const rowsOf = (userId: mongoose.Types.ObjectId) =>
	UserChallengeModel.find({ userId }).sort({ challengeId: 1 }).lean();

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await Promise.all(
		Object.values(mongoose.models).map((m) =>
			m.createCollection().then(() => m.syncIndexes())
		)
	);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await Promise.all(
		// Through the driver: an append-only model refuses a Mongoose deleteMany.
		Object.values(mongoose.models).map((m) => m.collection.deleteMany({}))
	);
});

test("a step added later reaches who entered the code, and nobody else", async () => {
	const setId = await contractWithCode("PARTY");
	const owner = await playerOnline();
	const other = await playerOnline();
	await redeemEventCode(owner, "party", NOW);
	await UserChallengeModel.updateOne(
		{ setId, userId: owner.userId },
		{ $set: { completedAt: NOW, progress: 10, status: "completed" } }
	);
	const added = await addStep(setId, "Second step");

	expect((await startLiveSets(NOW)).rows).toBe(1);
	const rows = await rowsOf(owner.userId);
	expect(rows.map((r) => r.status)).toEqual(["completed", "active"]);
	expect(String(rows[1]?.challengeId)).toBe(String(added._id));
	expect(await rowsOf(other.userId)).toHaveLength(0);
	expect((await startLiveSets(NOW)).rows).toBe(0);
});

test("a contract with a code that the player turned off stays off", async () => {
	const setId = await contractWithCode("QUIET");
	const owner = await playerOnline();
	await redeemEventCode(owner, "quiet", NOW);
	await disableSet(owner, setId, NOW);
	await addStep(setId, "Second step");

	expect(await startLiveSets(NOW)).toEqual({
		reenabled: 0,
		rows: 0,
		started: [],
	});
	expect((await rowsOf(owner.userId)).map((r) => r.status)).toEqual([
		"disabled",
	]);
});

// Challenge sets and challenges as the legacy import wrote them: 65 of 95
// sets and 189 of 520 challenges have no `unlockAt` (prod copy, 9 Dec 2026).
// GET /api/challenges/factory answered 500 on them (`unlockAt.toISOString`
// of undefined). Integration tests against the local replica set.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import type { HubChallenge } from "@hype/contracts/challenges";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	mongoose,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { redeemEventCode } from "./event-codes";
import { factoryOptions } from "./factory";
import { buildHub } from "./hub";
import { challengeLeaderboard } from "./leaderboards";
import { isUnlocked, unlockTime } from "./rules";

setDefaultTimeout(60_000);

const HOUR = 3_600_000;
const ROOT = {
	isRoot: true,
	steamId: null,
	userId: new mongoose.Types.ObjectId(),
};

/** A set and a challenge inserted through the driver, the way the import wrote them. */
async function legacySet(code = "") {
	const category = await ChallengeCategoryModel.create({
		enabled: true,
		name: "Legacy",
	});
	const setId = new mongoose.Types.ObjectId();
	await ChallengeSetModel.collection.insertOne({
		_id: setId,
		categoryId: category._id,
		code,
		enabled: true,
		expiresAt: null,
		legacyId: 7,
		name: "Imported set",
		uses: 0,
		usesRemaining: 0,
	});
	const challengeId = new mongoose.Types.ObjectId();
	await ChallengeModel.collection.insertOne({
		_id: challengeId,
		name: "Imported challenge",
		points: 5,
		setId,
	});
	return { category, challengeId, setId };
}

/** The hub entry of a challenge, wherever the hub nests it. */
function findChallenge(node: unknown, id: string): HubChallenge | null {
	if (Array.isArray(node)) {
		for (const item of node) {
			const hit = findChallenge(item, id);
			if (hit) {
				return hit;
			}
		}
		return null;
	}
	if (node && typeof node === "object") {
		const record = node as Record<string, unknown>;
		if (record.id === id && "locked" in record) {
			return record as unknown as HubChallenge;
		}
		return findChallenge(Object.values(record), id);
	}
	return null;
}

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[ChallengeCategoryModel, ChallengeSetModel, ChallengeModel].map((m) =>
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
		[ChallengeCategoryModel, ChallengeSetModel, ChallengeModel].map((m) =>
			m.collection.deleteMany({})
		)
	);
});

describe("unlockTime / isUnlocked", () => {
	test("a set without an unlock date never unlocks", () => {
		const now = new Date();
		expect(unlockTime(undefined)).toBe(Number.POSITIVE_INFINITY);
		expect(unlockTime(null)).toBe(Number.POSITIVE_INFINITY);
		expect(unlockTime(new Date(Number.NaN))).toBe(Number.POSITIVE_INFINITY);
		expect(isUnlocked({ enabled: true }, now)).toBe(false);
		expect(isUnlocked({ enabled: true, unlockAt: null }, now)).toBe(false);
		expect(
			isUnlocked(
				{ enabled: true, unlockAt: new Date(now.getTime() - HOUR) },
				now
			)
		).toBe(true);
	});
});

describe("import-shaped challenge rows", () => {
	test("factory options list a set without unlockAt as null, not a 500", async () => {
		const { setId } = await legacySet();
		const options = await factoryOptions(ROOT);
		const row = options.sets.find((s) => s.id === String(setId));
		expect(row?.unlockAt).toBeNull();
		expect(row?.expiresAt).toBeNull();
	});

	test("the hub skips the legacy set and locks a legacy challenge", async () => {
		const { setId } = await legacySet();
		const category = await ChallengeCategoryModel.create({
			enabled: true,
			name: "Live",
		});
		const live = await ChallengeSetModel.create({
			categoryId: category._id,
			enabled: true,
			name: "Live set",
			unlockAt: new Date(Date.now() - HOUR),
		});
		const challengeId = new mongoose.Types.ObjectId();
		await ChallengeModel.collection.insertOne({
			_id: challengeId,
			name: "Imported challenge in a live set",
			points: 5,
			setId: live._id,
		});
		const hub = await buildHub(new mongoose.Types.ObjectId());
		expect(JSON.stringify(hub)).not.toContain(String(setId));
		const entry = findChallenge(hub, String(challengeId));
		expect(entry?.locked).toBe(true);
		expect(entry?.unlockAt).toBeNull();
	});

	test("leaderboard and event code treat the missing date as locked", async () => {
		const { challengeId } = await legacySet("OLDCODE");
		await expect(challengeLeaderboard(challengeId)).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
		await expect(
			redeemEventCode(
				{
					steamId: "76561198000000001",
					userId: new mongoose.Types.ObjectId(),
				},
				"OLDCODE"
			)
		).rejects.toMatchObject({ code: "CODE_NOT_UNLOCKED" });
	});
});

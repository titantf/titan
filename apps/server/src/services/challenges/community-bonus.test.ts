// The bonus a community contract unlocks (#335): started once with the goal,
// counted by the servers until its end, against the local replica set.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import type { CommunityBonus } from "@hype/contracts/community-bonus";
import {
	ActivityModel,
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
	EventBoostModel,
	EventModel,
	GameServerModel,
	mongoose,
	ServerLogModel,
	StoreItemModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { activeEventBoosts } from "../game/economy/event-boosts";
import { completeCommunityChallenge, currentCommunityWeek } from "./community";
import { setPoolBonus } from "./community-goal-admin";

setDefaultTimeout(60_000);

const HOUR = 3_600_000;
const NOW = new Date("2026-12-24T12:00:00.000Z");
const later = (hours: number) => new Date(NOW.getTime() + hours * HOUR);
const SERVER = "10.9.1.1:27015";
const STAFF = {
	id: new mongoose.Types.ObjectId(),
	name: "Staff",
	steamId: "1",
};
const XP: CommunityBonus = { hours: 24, kind: "xp", strength: 100 };

/** A running week of 100 points, all of them made, with this bonus. */
async function week(bonus: CommunityBonus | null, progress = 100) {
	const contract = await CommunityChallengeModel.create({
		bonus,
		name: "Win waves",
		points: 100,
	});
	return await CommunityChallengeWeekModel.create({
		bonus,
		challengeId: contract._id,
		expiresAt: later(48),
		goal: 100,
		progress,
		rewardsByPlace: true,
		startedAt: later(-48),
		week: 7,
	});
}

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
	await StoreItemModel.create({
		legacyId: 2518,
		name: "Legendary Chest",
		quality: "legendary",
		type: "chest",
	});
});

describe("the goal is met", () => {
	test("its bonus starts once, however often the week is completed", async () => {
		const { _id } = await week(XP);
		expect((await currentCommunityWeek(NOW))?.bonus).toEqual({
			...XP,
			endsAt: null,
		});
		const runs = await Promise.allSettled([
			completeCommunityChallenge(NOW),
			completeCommunityChallenge(NOW),
		]);
		expect(
			runs.filter((r) => r.status === "fulfilled" && r.value.completed)
		).toHaveLength(1);
		expect((await completeCommunityChallenge(later(1))).completed).toBe(false);

		expect(await EventModel.countDocuments()).toBe(1);
		expect(await EventBoostModel.countDocuments()).toBe(1);
		expect(await EventModel.findById(_id).lean()).toMatchObject({
			endAt: later(24),
			pending: false,
			startAt: NOW,
			title: "Community bonus: +100% XP",
		});
		expect((await currentCommunityWeek(NOW))?.bonus).toEqual({
			...XP,
			endsAt: later(24).toISOString(),
		});
		const post = await ActivityModel.findOne({
			type: "challenges.community.completed",
		}).lean();
		expect(post?.payload).toMatchObject({
			bonus: "Every server now gets +100% XP for 24 hours.",
		});
	});

	test("the servers count it until its end", async () => {
		await week({ hours: 2, kind: "drops", strength: 2 });
		await completeCommunityChallenge(NOW);
		const at = (hours: number) => activeEventBoosts(SERVER, later(hours));
		expect(await at(1)).toMatchObject({
			gems: { strength: 2, title: "Community bonus: +2 gems a drop" },
			xp: { title: "" },
		});
		expect((await at(2.01)).gems.title).toBe("");
	});

	test("without a bonus nothing starts", async () => {
		await week(null);
		expect((await completeCommunityChallenge(NOW)).completed).toBe(true);
		expect(await EventModel.countDocuments()).toBe(0);
		expect((await currentCommunityWeek(NOW))?.bonus).toBeNull();
	});

	test("before the goal is met nothing starts", async () => {
		await week(XP, 99);
		expect((await completeCommunityChallenge(NOW)).completed).toBe(false);
		expect(await EventModel.countDocuments()).toBe(0);
	});

	test("a stored bonus outside the limits does not start", async () => {
		await week({ ...XP, strength: 5000 });
		await completeCommunityChallenge(NOW);
		expect(await EventModel.countDocuments()).toBe(0);
	});

	test("deleting its event stops it", async () => {
		const { _id } = await week(XP);
		await completeCommunityChallenge(NOW);
		await EventModel.updateOne({ _id }, { $set: { deleted: true } });
		expect((await activeEventBoosts(SERVER, later(1))).xp.title).toBe("");
		expect((await currentCommunityWeek(NOW))?.bonus?.endsAt).toBe(
			NOW.toISOString()
		);
	});
});

test("two events never add up: the strongest counts", async () => {
	await week(XP);
	await completeCommunityChallenge(NOW);
	const party = await EventModel.create({
		endAt: later(3),
		rsvpCounts: {},
		startAt: NOW,
		title: "Party",
	});
	await EventBoostModel.create({ eventId: party._id, text: "2X XP" });
	expect((await activeEventBoosts(SERVER, later(1))).xp).toEqual({
		strength: 200,
		title: "Party",
	});
	expect((await activeEventBoosts(SERVER, later(4))).xp.strength).toBe(100);
});

test("an all-day event counts for its 24 hours (#4044)", async () => {
	const day = await EventModel.create({
		endAt: later(-20),
		rsvpCounts: {},
		startAt: later(-20),
		title: "Christmas Day",
	});
	await EventBoostModel.create({ eventId: day._id, text: "2X XP" });
	const title = async (hours: number) =>
		(await activeEventBoosts(SERVER, later(hours))).xp.title;
	expect(await title(-21)).toBe("");
	expect(await title(0)).toBe("Christmas Day");
	expect(await title(3.9)).toBe("Christmas Day");
	expect(await title(4)).toBe("");
});

test("a server named without its port counts when it is the only one there", async () => {
	const party = await EventModel.create({
		endAt: later(3),
		rsvpCounts: {},
		serverIp: "10.9.1.1",
		startAt: NOW,
		title: "Party",
	});
	await EventBoostModel.create({ eventId: party._id, text: "2X XP" });
	await GameServerModel.create({ address: SERVER });
	const title = async (address: string) =>
		(await activeEventBoosts(address, later(1))).xp.title;
	expect(await title(SERVER)).toBe("Party");
	expect(await title("10.9.1.2:27015")).toBe("");
	await GameServerModel.create({ address: "10.9.1.1:27016" });
	expect(await title(SERVER)).toBe("");
});

describe("staff", () => {
	test("set it for the contract and its open week, in the audit log", async () => {
		const { _id, challengeId } = await week(null, 10);
		const id = String(challengeId);
		const set = (bonus: CommunityBonus | null) =>
			setPoolBonus(id, { bonus, reason: "Testing" }, STAFF, NOW);
		expect(await set(XP)).toMatchObject({
			current: { bonus: XP },
			pool: [{ bonus: XP }],
		});
		expect(await set(null)).toMatchObject({
			current: { bonus: null },
			pool: [{ bonus: null }],
		});
		expect(await ServerLogModel.countDocuments()).toBe(2);

		// A met goal keeps what it unlocked.
		await set(XP);
		await CommunityChallengeWeekModel.updateOne(
			{ _id },
			{ $set: { progress: 100 } }
		);
		await completeCommunityChallenge(NOW);
		expect(await set(null)).toMatchObject({
			current: { bonus: XP },
			pool: [{ bonus: null }],
		});
	});

	test("an unknown contract is refused", async () => {
		await expect(
			setPoolBonus(
				String(new mongoose.Types.ObjectId()),
				{ bonus: XP, reason: "Testing" },
				STAFF,
				NOW
			)
		).rejects.toMatchObject({ code: "NOT_FOUND" });
	});
});

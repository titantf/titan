// Live sets start on their own (#644): the pure rules, then the
// `challenges-auto-start` service against the local replica set (throwaway
// database).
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
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeRequirementModel,
	ChallengeSetModel,
	GamePresenceModel,
	mongoose,
	UserChallengeModel,
} from "@hype/db";
import { MAX_GAME_CHALLENGES } from "@hype/game-contract";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { loadChallengesSection } from "../game/challenges-contracts/challenges";
import type { GameServerCtx } from "../game/core/types";
import { disableSet, redeemEventCode } from "./activation";
import {
	planPlayerStart,
	type StartableSet,
	startLiveSets,
} from "./auto-start";
import { buildHub } from "./hub";
import { gamePriority, startsOnItsOwn } from "./rules";

setDefaultTimeout(60_000);

const HOUR = 3_600_000;
/** The section read here is the same on every server: any server will do. */
const TEST_SERVER = {
	_id: new mongoose.Types.ObjectId(),
	tags: [],
} as unknown as GameServerCtx;
// The game section reads the clock, so the sets are placed around it.
const NOW = new Date();
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const later = (ms: number) => new Date(NOW.getTime() + ms);

describe("startsOnItsOwn", () => {
	const live = {
		code: "",
		enabled: true,
		expiresAt: null,
		unlockAt: ago(HOUR),
	};

	test("an enabled set past its unlock time starts, past ones too", () => {
		expect(startsOnItsOwn(live, NOW)).toBe(true);
		expect(
			startsOnItsOwn({ ...live, unlockAt: ago(400 * 24 * HOUR) }, NOW)
		).toBe(true);
		expect(startsOnItsOwn({ ...live, unlockAt: NOW }, NOW)).toBe(true);
		expect(startsOnItsOwn({ ...live, code: null }, NOW)).toBe(true);
	});

	test("event, disabled, future, unscheduled and expired sets do not", () => {
		expect(startsOnItsOwn({ ...live, code: "XMAS" }, NOW)).toBe(false);
		expect(startsOnItsOwn({ ...live, enabled: false }, NOW)).toBe(false);
		expect(startsOnItsOwn({ ...live, unlockAt: later(1000) }, NOW)).toBe(false);
		expect(startsOnItsOwn({ ...live, unlockAt: null }, NOW)).toBe(false);
		expect(startsOnItsOwn({ ...live, expiresAt: NOW }, NOW)).toBe(false);
	});

	test("a pack with a gem price waits, until its free day (#190, #751)", () => {
		const priced = { ...live, gemPrice: 500 };
		expect(startsOnItsOwn(priced, NOW)).toBe(false);
		expect(startsOnItsOwn({ ...priced, freeAt: later(HOUR) }, NOW)).toBe(false);
		expect(startsOnItsOwn({ ...priced, freeAt: NOW }, NOW)).toBe(true);
		expect(startsOnItsOwn({ ...live, gemPrice: 0 }, NOW)).toBe(true);
	});
});

describe("planPlayerStart", () => {
	const a: StartableSet = {
		challengeIds: ["a1", "a2"],
		id: "A",
		requiredSetIds: [],
	};
	const b: StartableSet = {
		challengeIds: ["b1"],
		id: "B",
		requiredSetIds: ["A"],
	};
	const bySet = new Map([
		["A", ["a1", "a2"]],
		["B", ["b1"]],
		["EMPTY", []],
	]);

	test("a new player gets every challenge of every open set", () => {
		expect(planPlayerStart([a], bySet, [])).toEqual([
			{ missing: ["a1", "a2"], reenable: false, setId: "A" },
		]);
	});

	test("rows the player has stay; only new challenges are added", () => {
		expect(
			planPlayerStart([a], bySet, [
				{ challengeId: "a1", setId: "A", status: "active" },
				{ challengeId: "a2", setId: "A", status: "completed" },
			])
		).toEqual([]);
		expect(
			planPlayerStart([a], bySet, [
				{ challengeId: "a1", setId: "A", status: "completed" },
			])
		).toEqual([{ missing: ["a2"], reenable: false, setId: "A" }]);
	});

	test("a pack to unlock with gems is only for players who have it", () => {
		const paid = { ...a, ownersOnly: true };
		expect(planPlayerStart([paid], bySet, [])).toEqual([]);
		expect(
			planPlayerStart([paid], bySet, [
				{ challengeId: "a1", setId: "A", status: "completed" },
			])
		).toEqual([{ missing: ["a2"], reenable: false, setId: "A" }]);
	});

	test("a set the player disabled comes back", () => {
		expect(
			planPlayerStart([a], bySet, [
				{ challengeId: "a1", setId: "A", status: "disabled" },
				{ challengeId: "a2", setId: "A", status: "disabled" },
			])
		).toEqual([{ missing: [], reenable: true, setId: "A" }]);
	});

	test("a set waits until every challenge of its required sets is done", () => {
		expect(planPlayerStart([b], bySet, [])).toEqual([]);
		expect(
			planPlayerStart([b], bySet, [
				{ challengeId: "a1", setId: "A", status: "completed" },
				{ challengeId: "a2", setId: "A", status: "active" },
			])
		).toEqual([]);
		expect(
			planPlayerStart([b], bySet, [
				{ challengeId: "a1", setId: "A", status: "completed" },
				{ challengeId: "a2", setId: "A", status: "completed" },
			])
		).toEqual([{ missing: ["b1"], reenable: false, setId: "B" }]);
		expect(
			planPlayerStart([{ ...b, requiredSetIds: ["EMPTY"] }], bySet, [])
		).toEqual([{ missing: ["b1"], reenable: false, setId: "B" }]);
	});
});

describe("gamePriority", () => {
	test("pinned, then event sets, then the soonest end, then no end", () => {
		const slots = [
			{ code: "", expiresAt: null, name: "plain", pinned: false },
			{
				code: "",
				expiresAt: later(2 * HOUR),
				name: "ends later",
				pinned: false,
			},
			{ code: "", expiresAt: later(HOUR), name: "ends soon", pinned: false },
			{ code: "EVENT", expiresAt: null, name: "event", pinned: false },
			{ code: "", expiresAt: null, name: "pinned", pinned: true },
		];
		expect(slots.sort(gamePriority).map((s) => s.name)).toEqual([
			"pinned",
			"event",
			"ends soon",
			"ends later",
			"plain",
		]);
	});

	test("with no end date, the newest set comes first", () => {
		const set = (name: string, unlockAt: Date | null) => ({
			code: "",
			expiresAt: null,
			name,
			pinned: false,
			unlockAt,
		});
		const slots = [
			set("never unlocks", null),
			set("World Tour", new Date("2019-01-03T13:02:05Z")),
			set("Week 1", new Date("2020-05-03T16:00:00Z")),
		];
		expect(slots.sort(gamePriority).map((s) => s.name)).toEqual([
			"Week 1",
			"World Tour",
			"never unlocks",
		]);
	});
});

/* ------------------------------ with Mongo ------------------------------ */

const newUser = (n = 0) => ({
	steamId: String(76_561_198_100_000_000n + BigInt(n)),
	userId: new mongoose.Types.ObjectId(),
});

function category(enabled = true) {
	return ChallengeCategoryModel.create({ enabled, name: "Seasonal" });
}

async function makeSet(
	name: string,
	options: {
		categoryId?: mongoose.Types.ObjectId;
		challenges?: number;
		code?: string;
		enabled?: boolean;
		expiresAt?: Date | null;
		unlockAt?: Date | null;
	} = {}
) {
	const categoryId = options.categoryId ?? (await category())._id;
	const set = await ChallengeSetModel.create({
		categoryId,
		code: options.code ?? "",
		enabled: options.enabled ?? true,
		expiresAt: options.expiresAt ?? null,
		name,
		unlockAt: options.unlockAt ?? ago(HOUR),
	});
	if (options.unlockAt === null) {
		// Unscheduled, as 65 of the legacy sets are.
		await ChallengeSetModel.collection.updateOne(
			{ _id: set._id },
			{ $set: { unlockAt: null } }
		);
	}
	const challenges = await ChallengeModel.insertMany(
		Array.from({ length: options.challenges ?? 2 }, (_, i) => ({
			name: `${name} ${String(i).padStart(2, "0")}`,
			points: 10,
			setId: set._id,
			unlockAt: ago(HOUR),
		}))
	);
	return { challenges, set };
}

let session = 0;
async function online(
	user: ReturnType<typeof newUser>,
	endedAt: Date | null = null
) {
	session += 1;
	await GamePresenceModel.create({
		endedAt,
		installId: "install-1",
		lastSeenAt: NOW,
		serverId: new mongoose.Types.ObjectId(),
		sessionId: `install-1:${session}`,
		startedAt: ago(HOUR),
		steamId: user.steamId,
		userId: user.userId,
	});
}

const rowsOf = (userId: mongoose.Types.ObjectId) =>
	UserChallengeModel.find({ userId }).sort({ _id: 1 }).lean();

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

describe("startLiveSets", () => {
	test("every live set without a code starts for players on a server", async () => {
		const player = newUser(1);
		const away = newUser(2);
		await online(player);
		await online(away, ago(HOUR / 2));
		const smissmas = await makeSet("Smissmas 2026", {
			challenges: 5,
			expiresAt: later(30 * 24 * HOUR),
			unlockAt: new Date("2026-12-01T00:00:00Z"),
		});
		const week1 = await makeSet("Week 1", { unlockAt: ago(9 * 24 * HOUR) });
		await makeSet("Event", { code: "XMASPARTY" });
		await makeSet("Off", { enabled: false });
		await makeSet("Later", { unlockAt: later(HOUR) });
		await makeSet("Ended", { expiresAt: ago(1000), unlockAt: ago(2 * HOUR) });
		await makeSet("No date", { unlockAt: null });
		await makeSet("Hidden group", {
			categoryId: (await category(false))._id,
		});

		const first = await startLiveSets(NOW);
		expect(first.rows).toBe(7);
		expect(first.started.map((s) => s.name).sort()).toEqual([
			"Smissmas 2026",
			"Week 1",
		]);
		const rows = await rowsOf(player.userId);
		expect(rows).toHaveLength(7);
		expect(rows.every((r) => r.status === "active" && r.progress === 0)).toBe(
			true
		);
		expect(new Set(rows.map((r) => String(r.setId)))).toEqual(
			new Set([String(smissmas.set._id), String(week1.set._id)])
		);
		expect(rows.every((r) => r.steamId === player.steamId)).toBe(true);
		expect(await rowsOf(away.userId)).toHaveLength(0);

		// The hub shows both as running for the player.
		const hub = await buildHub(player.userId, NOW);
		const sets = hub.categories.flatMap((c) => c.sets);
		expect(
			sets
				.filter((s) => s.buckets.includes("active"))
				.map((s) => s.name)
				.sort()
		).toEqual(["Smissmas 2026", "Week 1"]);

		// A second run writes nothing.
		const second = await startLiveSets(NOW);
		expect(second).toEqual({ reenabled: 0, rows: 0, started: [] });
		expect(await rowsOf(player.userId)).toHaveLength(7);
	});

	test("progress stays; new challenges and disabled sets are picked up", async () => {
		const player = newUser(3);
		await online(player);
		const { challenges, set } = await makeSet("Week 2");
		await startLiveSets(NOW);
		const [first] = challenges;
		if (!first) {
			throw new Error("no challenge");
		}
		await UserChallengeModel.updateOne(
			{ challengeId: first._id, userId: player.userId },
			{ $set: { pinned: true, progress: 7 } }
		);
		await disableSet(player, set._id, NOW);
		await ChallengeModel.create({
			name: "Week 2 extra",
			points: 3,
			setId: set._id,
			unlockAt: ago(HOUR),
		});

		const run = await startLiveSets(NOW);
		expect(run.rows).toBe(1);
		expect(run.reenabled).toBe(1);
		const rows = await rowsOf(player.userId);
		expect(rows).toHaveLength(3);
		expect(rows.every((r) => r.status === "active")).toBe(true);
		const kept = rows.find((r) => String(r.challengeId) === String(first._id));
		expect(kept?.progress).toBe(7);
		expect(kept?.pinned).toBe(true);
	});

	test("a set starts once the sets it needs first are done", async () => {
		const player = newUser(4);
		await online(player);
		const first = await makeSet("Part 1");
		const second = await makeSet("Part 2");
		await ChallengeRequirementModel.create({
			requiredSetId: first.set._id,
			setId: second.set._id,
		});

		await startLiveSets(NOW);
		let setIds = new Set(
			(await rowsOf(player.userId)).map((r) => String(r.setId))
		);
		expect(setIds).toEqual(new Set([String(first.set._id)]));

		await UserChallengeModel.updateMany(
			{ setId: first.set._id, userId: player.userId },
			{ $set: { completedAt: NOW, progress: 10, status: "completed" } }
		);
		await startLiveSets(NOW);
		setIds = new Set((await rowsOf(player.userId)).map((r) => String(r.setId)));
		expect(setIds).toEqual(
			new Set([String(first.set._id), String(second.set._id)])
		);
	});

	test("event codes still work past a full list of started challenges, and the game keeps them", async () => {
		const player = newUser(5);
		await online(player);
		await makeSet("Big", { challenges: MAX_GAME_CHALLENGES });
		const event = await makeSet("Party", { challenges: 2, code: "PARTY" });
		await startLiveSets(NOW);
		expect(await rowsOf(player.userId)).toHaveLength(MAX_GAME_CHALLENGES);

		const redeemed = await redeemEventCode(player, "party", NOW);
		expect(redeemed.status).toBe("redeemed");
		expect(redeemed.activeCount).toBe(MAX_GAME_CHALLENGES + 2);
		// The player has every step of it: the job adds nothing.
		expect((await startLiveSets(NOW)).rows).toBe(0);

		const section = await loadChallengesSection({
			profile: null,
			server: TEST_SERVER,
			steamId: player.steamId,
			userId: player.userId,
		});
		expect(section.items).toHaveLength(MAX_GAME_CHALLENGES);
		const names = section.items.map((i) => i.name);
		expect(names).toContain("Party 00");
		expect(names).toContain("Party 01");
		expect(names).toEqual([...names].sort((x, y) => x.localeCompare(y)));
		expect(
			section.items.filter((i) => i.setId === String(event.set._id))
		).toHaveLength(2);
	});
});

describe("the tasks the game keeps (#812)", () => {
	const onServer = (player: ReturnType<typeof newUser>, tags: string[]) =>
		loadChallengesSection({
			profile: null,
			server: { ...TEST_SERVER, tags } as GameServerCtx,
			steamId: player.steamId,
			userId: player.userId,
		});
	const forMode = (setId: mongoose.Types.ObjectId, rule: string) =>
		ChallengeModel.updateMany(
			{ setId },
			{ $set: { filter: { gamemodes: { any: [rule] }, v: 1 } } }
		);
	const countOf = (
		section: Awaited<ReturnType<typeof onServer>>,
		setId: mongoose.Types.ObjectId
	) => section.items.filter((i) => i.setId === String(setId)).length;

	test("an MvM server keeps an old MvM set over newer sets of other modes", async () => {
		const player = newUser(6);
		await online(player);
		// Newer and first by name: before #812 they took every place.
		const arena = await makeSet("Arena", {
			challenges: MAX_GAME_CHALLENGES,
		});
		await forMode(arena.set._id, "Jailbreak");
		const night = await makeSet("Night", {
			challenges: 7,
			unlockAt: ago(1000 * HOUR),
		});
		await forMode(night.set._id, "*attack on teufort");
		await startLiveSets(NOW);

		const mvm = await onServer(player, ["mvm"]);
		expect(mvm.items).toHaveLength(MAX_GAME_CHALLENGES);
		expect(countOf(mvm, night.set._id)).toBe(7);
		// A Jailbreak server never gets the MvM set: it can't count there.
		const jail = await onServer(player, ["jailbreak"]);
		expect(countOf(jail, night.set._id)).toBe(0);
		expect(countOf(jail, arena.set._id)).toBe(MAX_GAME_CHALLENGES);
	});

	test("each set's first task comes before any set's second", async () => {
		const player = newUser(7);
		await online(player);
		const a = await makeSet("Alpha", { challenges: MAX_GAME_CHALLENGES });
		const b = await makeSet("Bravo", { challenges: MAX_GAME_CHALLENGES });
		await startLiveSets(NOW);
		const section = await onServer(player, []);
		expect(countOf(section, a.set._id)).toBe(MAX_GAME_CHALLENGES / 2);
		expect(countOf(section, b.set._id)).toBe(MAX_GAME_CHALLENGES / 2);
	});
});

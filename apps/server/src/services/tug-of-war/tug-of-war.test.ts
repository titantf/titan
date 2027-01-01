// Black vs White (#380) against the local replica set (throwaway database):
// XP counts once, nothing counts after the end, a side is picked once, and the
// winners get their contract once.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import type { TugSide } from "@hype/contracts/tug-of-war-rules";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	mongoose,
	NotificationModel,
	type TugEvent,
	TugEventModel,
	TugPlayerModel,
	UserChallengeModel,
	XpEntryModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { failOnCall } from "../market/testing/failpoint";
import { foldUntil } from "./fold";
import { runTugOfWar } from "./run";
import { payTug } from "./settle";
import { pickSide } from "./side";
import { cancelTug, endTug, startTug, tugAdmin } from "./staff";
import { getTugState } from "./view";

setDefaultTimeout(60_000);

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const START = new Date("2027-01-10T12:00:00.000Z");
const after = (minutes: number) => new Date(START.getTime() + minutes * MINUTE);
const STAFF = { id: new mongoose.Types.ObjectId(), name: "Admin" };

let players = 0;
function newPlayer() {
	players += 1;
	return {
		steamId: String(76_561_198_200_000_000n + BigInt(players)),
		userId: String(new mongoose.Types.ObjectId()),
	};
}
type Player = ReturnType<typeof newPlayer>;

async function makePack(
	options: { code?: string; contracts?: number; enabled?: boolean } = {}
) {
	const category = await ChallengeCategoryModel.create({
		enabled: true,
		name: "Community events",
	});
	const set = await ChallengeSetModel.create({
		categoryId: category._id,
		code: options.code ?? "",
		enabled: options.enabled ?? false,
		name: "Winners' campaign",
	});
	await ChallengeModel.insertMany(
		Array.from({ length: options.contracts ?? 2 }, (_, i) => ({
			name: `Contract ${i}`,
			points: 10,
			setId: set._id,
		}))
	);
	return set;
}

/** Starts an hour-long event. */
async function start(options: { pullXp?: number; rewardSetId?: string } = {}) {
	const rewardSetId = options.rewardSetId ?? String((await makePack())._id);
	const admin = await startTug(
		STAFF,
		{
			endsAt: after(60),
			name: "Winter pull",
			pullXp: options.pullXp ?? 100_000,
			rewardDays: 7,
			rewardSetId,
		},
		START
	);
	const live = admin.events.find((event) => event.status === "live");
	return { eventId: String(live?.id), rewardSetId };
}

async function join(eventId: string, side: TugSide, minutes = 0) {
	const player = newPlayer();
	await pickSide(player, { eventId, side }, after(minutes));
	return player;
}

const earn = (
	player: Player,
	minutes: number,
	delta: number,
	reason = "game:kill"
) =>
	XpEntryModel.create({
		balanceAfter: delta,
		createdAt: after(minutes),
		delta,
		reason,
		userId: player.userId,
	});

const load = async () =>
	(await TugEventModel.findOne().lean<TugEvent>()) as TugEvent;
const xpOf = async (player: Player) =>
	(await TugPlayerModel.findOne({ userId: player.userId }).lean())?.xp;

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
});
beforeEach(clearTestDatabase);
afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("picking a side", () => {
	test("is for good; the same pick again changes nothing", async () => {
		const { eventId } = await start();
		const player = newPlayer();
		await pickSide(player, { eventId, side: "black" }, after(1));
		await pickSide(player, { eventId, side: "black" }, after(2));
		await expect(
			pickSide(player, { eventId, side: "white" }, after(3))
		).rejects.toMatchObject({ code: "TUG_SIDE_PICKED", status: 409 });
		const rows = await TugPlayerModel.find().lean();
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ pickedAt: after(1), side: "black" });
	});

	test("two clicks at once put a player on one side", async () => {
		const { eventId } = await start();
		const player = newPlayer();
		const picks = await Promise.allSettled([
			pickSide(player, { eventId, side: "black" }, after(1)),
			pickSide(player, { eventId, side: "white" }, after(1)),
		]);
		expect(picks.filter((p) => p.status === "fulfilled")).toHaveLength(1);
		expect(await TugPlayerModel.countDocuments()).toBe(1);
	});

	test("is refused once the time is up", async () => {
		const { eventId } = await start();
		await expect(join(eventId, "black", 60)).rejects.toMatchObject({
			code: "TUG_OVER",
		});
	});
});

describe("adding up XP", () => {
	test("counts an entry once, however often the job runs", async () => {
		const { eventId } = await start();
		const player = await join(eventId, "black");
		await earn(player, 1, 300);
		await earn(player, 2, 200);
		await runTugOfWar(after(10));
		await runTugOfWar(after(10));
		await Promise.all([runTugOfWar(after(12)), runTugOfWar(after(12))]);
		expect(await xpOf(player)).toBe(500);
		expect((await load()).black).toMatchObject({ active: 1, xp: 500 });
	});

	test("two runs of the same step: one adds, the other stops", async () => {
		const { eventId } = await start();
		const player = await join(eventId, "white");
		await earn(player, 1, 300);
		const event = await load();
		const steps = await Promise.all([
			foldUntil(event, after(5)),
			foldUntil(event, after(5)),
		]);
		expect(steps.filter(Boolean)).toHaveLength(1);
		expect(await foldUntil(event, after(5))).toBeNull();
		expect(await xpOf(player)).toBe(300);
	});

	test("XP from before the pick, packs and players without a side do not count", async () => {
		const { eventId } = await start();
		const player = await join(eventId, "black", 5);
		await earn(player, 4, 1000);
		await earn(player, 6, 150);
		await earn(player, 6, 50_000, "game:store.use.expPack");
		await earn(player, 6, 50_000, "farm.harvest");
		await earn(newPlayer(), 6, 9000);
		await runTugOfWar(after(15));
		expect(await xpOf(player)).toBe(150);
		expect((await load()).black.xp).toBe(150);
	});

	test("the last minute waits: its writes may not be done yet", async () => {
		const { eventId } = await start();
		const player = await join(eventId, "black");
		await earn(player, 10, 500);
		await runTugOfWar(after(10.5));
		expect(await xpOf(player)).toBe(0);
		await runTugOfWar(after(12));
		expect(await xpOf(player)).toBe(500);
	});

	test("a player who did next to nothing does not pull the side down", async () => {
		const { eventId } = await start();
		const player = await join(eventId, "black");
		const idle = await join(eventId, "black");
		await earn(player, 1, 5000);
		await earn(idle, 1, 30);
		await runTugOfWar(after(10));
		const { event } = await getTugState(idle.userId, after(10));
		expect(event?.teams.black).toEqual({
			active: 1,
			players: 2,
			score: 1000,
			xp: 5000,
		});
	});
});

describe("the end", () => {
	test("late XP never counts, and the side in front wins", async () => {
		const { eventId, rewardSetId } = await start();
		const black = await join(eventId, "black");
		const white = await join(eventId, "white");
		await earn(black, 59, 600);
		await earn(white, 58, 500);
		await earn(white, 60, 90_000);
		await earn(white, 61, 90_000);

		// The time is up, but the last XP is still being written.
		expect((await runTugOfWar(after(61))).ended).toBe(false);
		expect((await getTugState(null, after(61))).event?.phase).toBe("counting");
		expect((await runTugOfWar(after(62))).ended).toBe(true);

		const event = await load();
		expect(event).toMatchObject({ status: "ended", winner: "black" });
		expect(event.endedAt).toEqual(after(60));
		expect(await xpOf(white)).toBe(500);
		await runTugOfWar(after(70));
		expect(await xpOf(white)).toBe(500);

		// Only the winner has the contract, for seven days.
		const rows = await UserChallengeModel.find().lean();
		expect(rows).toHaveLength(2);
		expect(new Set(rows.map((r) => String(r.userId)))).toEqual(
			new Set([black.userId])
		);
		const pack = await ChallengeSetModel.findById(rewardSetId).lean();
		expect(pack).toMatchObject({ enabled: true, unlockAt: after(62) });
		expect(pack?.expiresAt).toEqual(new Date(after(62).getTime() + 7 * DAY));
		expect(pack?.code).toStartWith("BVW-");
	});

	test("a side with the rope at its end wins at once", async () => {
		const { eventId } = await start({ pullXp: 1000 });
		const white = await join(eventId, "white");
		await earn(white, 1, 5000);
		const result = await runTugOfWar(after(20));
		expect(result.ended).toBe(true);
		const event = await load();
		expect(event).toMatchObject({ status: "ended", winner: "white" });
		expect(event.endedAt).toEqual(after(5));
	});

	test("a draw rewards both sides", async () => {
		const { eventId } = await start();
		await earn(await join(eventId, "black"), 1, 500);
		await earn(await join(eventId, "white"), 1, 500);
		expect(await runTugOfWar(after(70))).toEqual({ ended: true, rewarded: 2 });
		expect((await load()).winner).toBe("draw");
	});

	test("nobody played: nobody wins and the pack stays shut", async () => {
		const { eventId, rewardSetId } = await start();
		await join(eventId, "black");
		await runTugOfWar(after(70));
		expect(await load()).toMatchObject({ status: "ended", winner: null });
		const pack = await ChallengeSetModel.findById(rewardSetId).lean();
		expect(pack?.enabled).toBe(false);
	});

	test("the contract and its message come once", async () => {
		const { eventId } = await start();
		const winner = await join(eventId, "black");
		await earn(winner, 1, 500);
		await runTugOfWar(after(70));
		const event = await load();
		await Promise.all([payTug(event, after(71)), payTug(event, after(71))]);
		await runTugOfWar(after(72));
		expect(await UserChallengeModel.countDocuments()).toBe(2);
		expect(
			await NotificationModel.countDocuments({ recipientId: winner.userId })
		).toBe(1);
		expect((await getTugState(winner.userId, after(72))).viewer).toEqual({
			active: true,
			rewarded: true,
			side: "black",
			xp: 500,
		});
	});

	test("an empty pack: staff read why, and the winners get it later", async () => {
		const { eventId, rewardSetId } = await start();
		await earn(await join(eventId, "black"), 1, 500);
		await ChallengeModel.deleteMany({ setId: rewardSetId });
		expect((await runTugOfWar(after(70))).rewarded).toBe(0);
		expect((await tugAdmin(after(70))).events[0]?.rewardProblem).toBeString();
		await ChallengeModel.create({
			name: "Added later",
			points: 5,
			setId: rewardSetId,
		});
		expect((await runTugOfWar(after(71))).rewarded).toBe(1);
		expect((await tugAdmin(after(71))).events[0]).toMatchObject({
			rewarded: 1,
			rewardProblem: null,
			winners: 1,
		});
	});
});

describe("an event that fails", () => {
	/** An event that is over; its winner waits for a contract in the pack. */
	async function owedEvent() {
		const { eventId, rewardSetId } = await start();
		const winner = await join(eventId, "black");
		await earn(winner, 1, 500);
		await ChallengeModel.deleteMany({ setId: rewardSetId });
		expect(await runTugOfWar(after(70))).toEqual({ ended: true, rewarded: 0 });
		return { rewardSetId, winner };
	}
	const refill = (setId: string) =>
		ChallengeModel.create({ name: "Added later", points: 5, setId });
	const told = (player: Player) =>
		NotificationModel.countDocuments({ recipientId: player.userId });

	test("the live event does not hold up the rewards of an ended one", async () => {
		const { rewardSetId, winner } = await owedEvent();
		await refill(rewardSetId);
		await start();
		// The first update of the run is the claim to say the score.
		const armed = failOnCall(TugEventModel, "updateOne");
		try {
			await expect(runTugOfWar(after(31))).rejects.toThrow(
				"1 steps of Black vs White failed"
			);
		} finally {
			armed.restore();
		}
		expect(await told(winner)).toBe(1);
		expect(await runTugOfWar(after(32))).toEqual({ ended: false, rewarded: 0 });
		expect(
			await UserChallengeModel.countDocuments({ userId: winner.userId })
		).toBe(1);
	});

	test("one ended event does not hold up the next, and is paid later", async () => {
		const first = await owedEvent();
		const second = await owedEvent();
		await refill(first.rewardSetId);
		await refill(second.rewardSetId);
		const armed = failOnCall(NotificationModel, "insertMany");
		try {
			await expect(runTugOfWar(after(71))).rejects.toThrow(
				"1 steps of Black vs White failed"
			);
		} finally {
			armed.restore();
		}
		expect((await told(first.winner)) + (await told(second.winner))).toBe(1);

		expect((await runTugOfWar(after(72))).rewarded).toBe(1);
		expect((await runTugOfWar(after(73))).rewarded).toBe(0);
		expect([await told(first.winner), await told(second.winner)]).toEqual([
			1, 1,
		]);
	});
});

describe("staff", () => {
	test("one event at a time", async () => {
		await start();
		await expect(start()).rejects.toMatchObject({ code: "TUG_LIVE" });
		expect(await TugEventModel.countDocuments()).toBe(1);
	});

	test("a pack players can already have cannot be the reward", async () => {
		const open = await makePack({ enabled: true });
		const empty = await makePack({ contracts: 0 });
		const used = await makePack();
		const contract = await ChallengeModel.findOne({ setId: used._id }).lean();
		await UserChallengeModel.create({
			challengeId: contract?._id,
			setId: used._id,
			steamId: "76561198000000001",
			userId: new mongoose.Types.ObjectId(),
		});
		const coded = await makePack({ code: "WINTER", enabled: true });
		expect((await tugAdmin(START)).packs).toEqual([
			{
				contracts: 2,
				hasCode: true,
				id: String(coded._id),
				name: "Winners' campaign",
			},
		]);
		for (const pack of [open, empty, used]) {
			// biome-ignore lint/performance/noAwaitInLoops: one pack after the other
			await expect(
				start({ rewardSetId: String(pack._id) })
			).rejects.toMatchObject({ code: "TUG_PACK_UNFIT" });
		}
		expect(await TugEventModel.countDocuments()).toBe(0);
		// The old code of the chosen pack stops working, and the pack closes.
		await start({ rewardSetId: String(coded._id) });
		const shut = await ChallengeSetModel.findById(coded._id).lean();
		expect(shut?.enabled).toBe(false);
		expect(shut?.code).not.toBe("WINTER");
	});

	test("an early end counts the XP until then", async () => {
		const { eventId } = await start();
		const white = await join(eventId, "white");
		await earn(white, 9, 400);
		await earn(white, 11, 400);
		await endTug(STAFF, { eventId, reason: "Testing" }, after(10));
		await expect(
			endTug(STAFF, { eventId, reason: "Again" }, after(10))
		).rejects.toMatchObject({ code: "TUG_OVER" });
		await runTugOfWar(after(12));
		expect(await load()).toMatchObject({ status: "ended", winner: "white" });
		expect(await xpOf(white)).toBe(400);
	});

	test("a cancelled event has no winner and leaves the site", async () => {
		const { eventId, rewardSetId } = await start();
		await earn(await join(eventId, "white"), 1, 5000);
		await cancelTug(STAFF, { eventId, reason: "Testing" }, after(5));
		await runTugOfWar(after(70));
		expect(await load()).toMatchObject({ status: "cancelled", winner: null });
		expect(await UserChallengeModel.countDocuments()).toBe(0);
		const pack = await ChallengeSetModel.findById(rewardSetId).lean();
		expect(pack?.enabled).toBe(false);
		expect(await getTugState(null, after(70))).toEqual({
			event: null,
			past: [],
			viewer: null,
		});
	});
});

// A whole tournament on the server job (#108): players who are online are
// entered, each round is counted once, a small field still gives a winner,
// and rewards and the post go out once however often the job runs.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { TOURNAMENT_GRACE_MS } from "@hype/contracts/tournaments";
import { tournamentInputSchema } from "@hype/contracts/tournaments-schemas";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	COMMUNITY_EVENT_CATEGORY_LEGACY_ID,
	GamePresenceModel,
	LawModuleModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	PostModel,
	ProfileModel,
	StoreItemModel,
	TournamentModel,
	TournamentPlayerModel,
	UserChallengeModel,
	UserModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { failOnCall } from "../market/testing/failpoint";
import { tournamentOf } from "./common";
import { cutRound } from "./cut";
import { runTournaments } from "./run";
import { cancelTournament, createTournament, startTournament } from "./staff";
import { tournamentDetail } from "./views";

setDefaultTimeout(60_000);

const HOUR_MS = 3_600_000;
const ROUND_HOURS = 24;
const NOW = new Date();
const START = new Date(NOW.getTime() + HOUR_MS);
/** `hours` after the first round starts. */
const at = (hours: number) => new Date(START.getTime() + hours * HOUR_MS);
/** When round `i` can be counted. */
const countedAt = (i: number) =>
	new Date(at((i + 1) * ROUND_HOURS).getTime() + TOURNAMENT_GRACE_MS);

const staff = {
	id: new mongoose.Types.ObjectId(),
	isRoot: true,
	name: "Staff",
};
const NOTHING = {
	cancelled: 0,
	counted: 0,
	ended: 0,
	entered: 0,
	opened: 0,
	paid: 0,
	rows: 0,
};

interface Player {
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

let seq = 0;
let creditsId = "";

/** A player with an account who is on a server now. */
async function online(): Promise<Player> {
	seq += 1;
	const steamId = String(76_561_198_570_000_000n + BigInt(seq));
	const userId = new mongoose.Types.ObjectId();
	await UserModel.create({
		_id: userId,
		email: `${steamId}@steam.invalid`,
		name: `user-${steamId}`,
		steamId,
	});
	await ProfileModel.create({ name: `P${seq}`, steamId, userId });
	await GamePresenceModel.create({
		endedAt: null,
		installId: "install-1",
		lastSeenAt: NOW,
		serverId: new mongoose.Types.ObjectId(),
		sessionId: `install-1:${seq}`,
		startedAt: NOW,
		steamId,
		userId,
	});
	return { steamId, userId };
}

/** Three rounds of a day each, on the calendar `days` after the first start. */
async function started(days = 0): Promise<string> {
	const round = (name: string, i: number, keep: number) => ({
		endsAt: at((days + i + 1) * ROUND_HOURS).toISOString(),
		keep,
		name,
		startsAt: at((days + i) * ROUND_HOURS).toISOString(),
		task: { code: "kill", goal: 20 },
	});
	const values = tournamentInputSchema.parse({
		name: "Battle",
		rewards: [
			{
				fromPlace: 1,
				items: [{ itemId: creditsId, quantity: 5 }],
				toPlace: 1,
			},
			{
				fromPlace: 2,
				items: [{ itemId: creditsId, quantity: 2 }],
				toPlace: 3,
			},
		],
		rounds: [
			round("Qualifier", 0, 0),
			round("Semi finals", 1, 50),
			round("Final", 2, 1),
		],
	});
	const id = await createTournament(staff, values);
	await startTournament(staff, id, NOW);
	return id;
}

/** What the game servers count for a player in round `i`. */
async function score(
	id: string,
	i: number,
	{ userId }: Player,
	progress: number,
	completedAt: Date | null = null
): Promise<void> {
	const { rounds } = await tournamentOf(id);
	const { matchedCount } = await UserChallengeModel.updateOne(
		{ challengeId: rounds[i]?.challengeId, userId },
		{ $set: { completedAt, progress } }
	);
	expect(matchedCount).toBe(1);
}

const stateOf = (id: string, { userId }: Player) =>
	TournamentPlayerModel.findOne(
		{ tournamentId: id, userId },
		{ _id: 0, place: 1, round: 1, status: 1 }
	).lean<{ place: number | null; round: number; status: string }>();

/** In cents: a reward of 5 credits is $5. */
const creditsOf = async ({ userId }: Player) =>
	(await ProfileModel.findOne({ userId }).lean())?.credits ?? 0;

const notices = (type: string) => NotificationModel.countDocuments({ type });

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[TournamentPlayerModel, UserChallengeModel, UserModel].map((m) => m.init())
	);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await clearTestDatabase();
	await ChallengeCategoryModel.create({
		enabled: true,
		legacyId: COMMUNITY_EVENT_CATEGORY_LEGACY_ID,
		name: "Events",
	});
	await LawModuleModel.create({ code: "kill", description: "Kills" });
	const credits = await StoreItemModel.create({
		legacyId: 2301,
		name: "Credits",
		quality: "Mythic",
		type: "Display",
	});
	creditsId = String(credits._id);
});

describe("the first round", () => {
	test("opens at its time, once, and enters who is online", async () => {
		const [a, b] = [await online(), await online()];
		const banned = await online();
		await UserModel.updateOne(
			{ _id: banned.userId },
			{ $set: { banned: true } }
		);
		const id = await started();

		expect(await runTournaments(NOW)).toEqual(NOTHING);
		expect(await ChallengeSetModel.countDocuments({})).toBe(0);

		expect(await runTournaments(START)).toEqual({
			...NOTHING,
			entered: 2,
			opened: 1,
			rows: 2,
		});
		expect(await runTournaments(START)).toEqual(NOTHING);
		const [set] = await ChallengeSetModel.find({}).lean();
		expect(set).toMatchObject({
			enabled: true,
			expiresAt: at(ROUND_HOURS),
			name: "Battle: Qualifier",
		});
		expect(await ChallengeModel.countDocuments({})).toBe(1);
		expect(await stateOf(id, a)).toMatchObject({ round: 0, status: "playing" });
		expect(await stateOf(id, b)).toMatchObject({ round: 0, status: "playing" });
		expect(await stateOf(id, banned)).toBeNull();

		// Somebody who comes later is entered too; after the end nobody is.
		await online();
		expect(await runTournaments(at(5))).toEqual({
			...NOTHING,
			entered: 1,
			rows: 1,
		});
		await online();
		expect(await runTournaments(at(ROUND_HOURS))).toEqual(NOTHING);
	});

	test("with no player who scored there is no winner and no post", async () => {
		await online();
		const id = await started();
		await runTournaments(START);
		expect(await runTournaments(countedAt(0))).toEqual({
			...NOTHING,
			counted: 1,
			ended: 1,
		});
		expect(await runTournaments(countedAt(0))).toEqual(NOTHING);
		expect(await tournamentOf(id)).toMatchObject({
			rewardsPaidAt: countedAt(0),
			status: "ended",
			winnerId: null,
		});
		expect(await PostModel.countDocuments({ kind: "tournament_top" })).toBe(0);
	});

	test("one player who scored wins at once", async () => {
		const [a] = [await online(), await online()];
		const id = await started();
		await runTournaments(START);
		await score(id, 0, a, 3);
		expect(await runTournaments(countedAt(0))).toEqual({
			...NOTHING,
			counted: 1,
			ended: 1,
			paid: 1,
		});
		expect(await stateOf(id, a)).toMatchObject({ place: 1, status: "winner" });
		expect(await ChallengeSetModel.countDocuments({})).toBe(1);
		// The page shows when it really ended, not the end of the final (#4451).
		expect(await tournamentDetail(id, null, countedAt(0))).toMatchObject({
			endsAt: countedAt(0).toISOString(),
			status: "ended",
		});
	});
});

describe("a small tournament to its end", () => {
	test("goes on by the tie rule and pays each place once", async () => {
		const [first, second, third, idle, cheat] = [
			await online(),
			await online(),
			await online(),
			await online(),
			await online(),
		];
		const id = await started();
		await runTournaments(START);
		await score(id, 0, first, 20, at(1));
		await score(id, 0, second, 20, at(2));
		await score(id, 0, third, 10);
		await score(id, 0, cheat, 20, at(0.5));
		await UserModel.updateOne(
			{ _id: cheat.userId },
			{ $set: { banned: true } }
		);

		// The late progress has its minutes before anybody is counted.
		expect(await runTournaments(at(ROUND_HOURS))).toEqual(NOTHING);
		// Counted, and the next round opens in the same run.
		expect(await runTournaments(countedAt(0))).toEqual({
			...NOTHING,
			counted: 1,
			opened: 1,
			rows: 2,
		});
		expect(await runTournaments(countedAt(0))).toEqual(NOTHING);
		expect(await stateOf(id, first)).toMatchObject({
			round: 1,
			status: "playing",
		});
		expect(await stateOf(id, third)).toEqual({
			place: 3,
			round: 0,
			status: "out",
		});
		expect(await stateOf(id, idle)).toEqual({
			place: null,
			round: 0,
			status: "out",
		});
		expect(await stateOf(id, cheat)).toMatchObject({ status: "removed" });
		expect((await tournamentOf(id)).rounds[0]).toMatchObject({
			advanced: 2,
			entered: 3,
		});

		// Two go on also when only one of them finished.
		await score(id, 1, first, 20, at(30));
		await runTournaments(countedAt(1));
		expect(await stateOf(id, second)).toMatchObject({
			round: 2,
			status: "playing",
		});

		await score(id, 2, second, 20, at(50));
		await score(id, 2, first, 19);
		expect(await runTournaments(countedAt(2))).toEqual({
			...NOTHING,
			counted: 1,
			ended: 1,
			paid: 3,
		});
		// Again, also when the mark that everything was paid is lost.
		expect(await runTournaments(countedAt(2))).toEqual(NOTHING);
		await TournamentModel.updateOne(
			{ _id: id },
			{ $set: { rewardsPaidAt: null } }
		);
		expect(await runTournaments(countedAt(2))).toEqual(NOTHING);

		expect(await stateOf(id, second)).toEqual({
			place: 1,
			round: 2,
			status: "winner",
		});
		expect(await stateOf(id, first)).toEqual({
			place: 2,
			round: 2,
			status: "out",
		});
		expect(String((await tournamentOf(id)).winnerId)).toBe(
			String(second.userId)
		);
		expect(await creditsOf(second)).toBe(500);
		expect(await creditsOf(first)).toBe(200);
		expect(await creditsOf(third)).toBe(200);
		expect(await creditsOf(idle)).toBe(0);
		expect(await notices("tournament.reward")).toBe(3);
		expect(await notices("tournament.won")).toBe(1);
		expect(await notices("tournament.advanced")).toBe(4);
		expect(await notices("tournament.out")).toBe(2);
		expect(await PostModel.countDocuments({ kind: "tournament_top" })).toBe(1);
	});

	test("a job that was off catches up on every round", async () => {
		const [a, b] = [await online(), await online()];
		const id = await started();
		await runTournaments(START);
		await score(id, 0, a, 20, at(1));
		await score(id, 0, b, 20, at(2));
		expect(await runTournaments(countedAt(2))).toMatchObject({
			counted: 3,
			ended: 1,
			paid: 2,
		});
		// Nobody could score in the later rounds: the better place before wins.
		expect(await stateOf(id, a)).toMatchObject({ place: 1, status: "winner" });
		expect(await stateOf(id, b)).toMatchObject({ place: 2, status: "out" });
	});

	test("a tournament that cannot pay does not keep back the rewards of the next (#4033)", async () => {
		const player = await online();
		const [broken, next] = [await started(), await started(4)];
		/** A run in which the first reward cannot be given. */
		const failing = async (now: Date) => {
			const armed = failOnCall(LedgerEntryModel, "insertMany");
			try {
				await expect(runTournaments(now)).rejects.toThrow(
					"1 steps of the tournaments failed"
				);
			} finally {
				armed.restore();
			}
		};
		await runTournaments(START);
		await score(broken, 0, player, 20, at(1));
		// Its reward fails while the next one starts, and again at the next's end.
		await failing(at(4 * ROUND_HOURS));
		expect(await creditsOf(player)).toBe(0);
		await score(next, 0, player, 20, at(4 * ROUND_HOURS + 1));
		await failing(countedAt(4));
		expect(await creditsOf(player)).toBe(500);
		expect(await stateOf(next, player)).toMatchObject({ status: "winner" });
		expect(await runTournaments(countedAt(4))).toEqual({ ...NOTHING, paid: 1 });
		expect(await creditsOf(player)).toBe(1000);
	});
});

test("a cancelled tournament closes its round, tells its players once and pays nothing", async () => {
	const [a, b] = [await online(), await online()];
	const id = await started();
	await runTournaments(START);
	await score(id, 0, a, 20, at(1));
	await cancelTournament(staff, id, "Wrong task", at(3));
	expect((await ChallengeSetModel.findOne({}).lean())?.expiresAt).toEqual(
		at(3)
	);
	expect(await runTournaments(at(3))).toEqual({ ...NOTHING, cancelled: 2 });
	expect(await runTournaments(countedAt(2))).toEqual(NOTHING);
	expect(await notices("tournament.cancelled")).toBe(2);
	expect(await creditsOf(a)).toBe(0);
	expect(await stateOf(id, b)).toMatchObject({ place: null, status: "out" });
});

test("a tournament cancelled while its round is counted tells nobody that they go on (#4596)", async () => {
	const [a, b] = [await online(), await online()];
	const id = await started();
	await runTournaments(START);
	await score(id, 0, a, 20, at(1));
	await score(id, 0, b, 20, at(2));
	const running = await tournamentOf(id);
	await cancelTournament(staff, id, "Wrong task", at(ROUND_HOURS));
	expect(await cutRound(running, 0, countedAt(0))).toBeNull();
	expect(await stateOf(id, a)).toMatchObject({ round: 0, status: "playing" });
	expect(await notices("tournament.advanced")).toBe(0);
	expect(await runTournaments(countedAt(0))).toEqual({
		...NOTHING,
		cancelled: 2,
	});
	expect(await notices("tournament.cancelled")).toBe(2);
});

test("a round waits for late progress when the API has only just started (#4608)", async () => {
	const [a, b] = [await online(), await online()];
	const id = await started();
	await runTournaments(START);
	await score(id, 0, a, 5);
	expect(await runTournaments(countedAt(0), { upMs: 1000 })).toEqual(NOTHING);
	await score(id, 0, b, 20, at(23));
	expect(await runTournaments(countedAt(0), { upMs: HOUR_MS })).toMatchObject({
		counted: 1,
	});
	const [round] = (await tournamentOf(id)).rounds;
	expect(round).toMatchObject({ entered: 2 });
});

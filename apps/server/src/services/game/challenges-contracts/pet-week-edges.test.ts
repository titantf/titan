// The two edges of Pet Week with the server's clock moved (#2592): a server
// that is away when it opens, minutes and rewards that come right at the end
// or are told late, and a game that still shows the list from before the end.
import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { petFoodFunction } from "@hype/contracts/pets/care";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	GamePlayerRevModel,
	LawModuleModel,
	UserChallengeModel,
} from "@hype/db";
import { MAX_GAME_CHALLENGES } from "@hype/game-contract";

import { startLiveSets } from "../../challenges/auto-start";
import { PLAY_ACTIVE } from "../../challenges/mode-modules";
import { PET_WEEK } from "../../challenges/pet-week-pack";
import { makePlayer, type Player } from "../../inventory/history-test-helpers";
import { givePet } from "../../inventory/pets/testing";
import { playerOf, wearPet } from "../economy/pet.fixtures";
import { createSimServer } from "../testing/sim";
import {
	A,
	B,
	counters,
	join,
	sectionOf,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";
import {
	COMMON_EGG,
	clockTo,
	feed,
	gemsPaid,
	held,
	meal,
	played,
	prepare,
	progressOf,
	progressTo,
	rowOf,
	setFood,
} from "./pet-week.fixtures";

setupSuite();
afterEach(() => {
	setSystemTime();
});

const GOALS = PET_WEEK.challenges.length;

/** How many goals of the pack the player has. */
async function goalsOf({ userId }: Player): Promise<number> {
	const set = await ChallengeSetModel.findOne({ name: PET_WEEK.name }).lean();
	return await UserChallengeModel.countDocuments({ setId: set?._id, userId });
}

/** Every goal is done but this one, which is at `progress`. */
async function onlyLeft(player: Player, module: string, progress: number) {
	const row = await rowOf(player, module);
	await UserChallengeModel.updateMany(
		{ _id: { $ne: row?._id }, setId: row?.setId, userId: player.userId },
		{ $set: { completedAt: new Date(), status: "completed" } }
	);
	await progressTo(player, module, progress);
}

/** Another campaign without an end, held by the player: ids of their rows. */
async function otherCampaign(player: Player, names: string[], pinned = false) {
	const law = await LawModuleModel.findOne({ code: PLAY_ACTIVE }).lean();
	const category = await ChallengeCategoryModel.create({
		description: "Other",
		name: "Other",
	});
	const unlockAt = new Date("2026-11-01T00:00:00Z");
	const set = await ChallengeSetModel.create({
		categoryId: category._id,
		description: "Other",
		enabled: true,
		name: "Other",
		unlockAt,
	});
	const goals = await ChallengeModel.insertMany(
		names.map((name) => ({
			lawModuleId: law?._id,
			name,
			points: 500,
			setId: set._id,
			unlockAt,
		}))
	);
	const rows = await UserChallengeModel.insertMany(
		goals.map((goal) => ({
			challengeId: goal._id,
			pinned,
			setId: set._id,
			steamId: player.steamId,
			userId: player.userId,
		}))
	);
	return rows.map((row) => String(row._id));
}

/** The names of the player's challenges in the order the game gets them. */
async function namesInGame(steamId: string): Promise<string[]> {
	const snap = await suite.sim.snapshot(steamId, { sections: ["challenges"] });
	const { items } = sectionOf(snap, "challenges") as {
		items: { name: string }[];
	};
	return items.map(({ name }) => name);
}

/** Sends what waits; the challenge values the game is told to show for A. */
async function shown(): Promise<Record<string, unknown>> {
	const { responses } = await suite.sim.flush();
	return Object.fromEntries(
		Object.entries(responses[0]?.body?.hot[A] ?? {}).filter(([path]) =>
			path.startsWith("challenges.")
		)
	);
}

/** The rev of A's challenges: the game fetches the list again after a new one. */
const revOf = async () => (await suite.sim.revs([A])).revs[A]?.challenges ?? "";

/** The rev of A's challenges is from `time` (the test can't move its clock). */
async function revAt(time: string) {
	await GamePlayerRevModel.updateOne(
		{ steamId: A },
		{ $set: { "revs.challenges": `${Date.parse(time) / 1000}000001` } }
	);
}

describe("the start", () => {
	test("not a second early, and hours late when the server was away", async () => {
		await prepare();
		await join(A);
		const player = await playerOf(A);
		setSystemTime(new Date("2027-01-02T15:59:59Z"));
		await startLiveSets();
		expect(await goalsOf(player)).toBe(0);

		// The first run after four hours away, and the next one, at once.
		await clockTo("2027-01-02T20:00:00Z");
		await Promise.allSettled([startLiveSets(), startLiveSets()]);
		expect(await goalsOf(player)).toBe(GOALS);
		expect(await progressOf(player, "pet_play")).toBe(0);
	});

	test("a minute with a pet from before it does not count", async () => {
		await prepare();
		await join(A);
		const player = await playerOf(A);
		await wearPet(A);
		await clockTo("2027-01-02T16:00:05Z");
		// Full at 15:59:55, told at 16:00:05.
		played(60, 10);
		await suite.sim.flush();
		expect(await progressOf(player, "pet_play")).toBe(0);

		await clockTo("2027-01-02T16:10:00Z");
		played(60, 0);
		await suite.sim.flush();
		expect(await progressOf(player, "pet_play")).toBe(1);
	});
});

describe("the end", () => {
	/** A wears a pet and has one minute left of the whole pack. */
	async function oneMinuteLeft() {
		await prepare();
		await join(A);
		const player = await playerOf(A);
		await wearPet(A);
		await clockTo("2027-01-09T15:00:00Z");
		await onlyLeft(player, "pet_play", 119);
		return player;
	}

	test("the last minute with a pet counts when it is told after the end", async () => {
		const player = await oneMinuteLeft();
		await clockTo("2027-01-09T16:00:05Z");
		played(60, 10);
		await suite.sim.flush({ duplicate: true });
		expect((await rowOf(player, "pet_play"))?.status).toBe("completed");
		expect(await gemsPaid(player)).toEqual([500]);
	});

	test("a minute that was full after the end does not", async () => {
		const player = await oneMinuteLeft();
		await clockTo("2027-01-09T16:00:05Z");
		played(60, 0);
		await suite.sim.flush();
		expect(await progressOf(player, "pet_play")).toBe(119);
		expect(await gemsPaid(player)).toEqual([]);
	});

	test("what waited for hours while the server was away counts once", async () => {
		await prepare();
		await join(A);
		const player = await playerOf(A);
		await clockTo("2027-01-09T15:59:50Z");
		await onlyLeft(player, PLAY_ACTIVE, 119);
		const play = await rowOf(player, PLAY_ACTIVE);
		counters(A, { [`challenge:${String(play?._id)}`]: 1 });

		// Back at seven: the first answer is lost, so all of it is sent again.
		setSystemTime(new Date("2027-01-09T19:00:00Z"));
		await suite.sim.flush({ dropResponse: true });
		await suite.sim.flush({ duplicate: true });
		expect((await rowOf(player, PLAY_ACTIVE))?.status).toBe("completed");
		expect(await held(player, COMMON_EGG)).toHaveLength(1);
		expect(await gemsPaid(player)).toEqual([500]);
	});

	test("two last meals at once pay one bonus, and it stays after the end", async () => {
		await prepare();
		const player = await makePlayer("last-second");
		const pet = await givePet(player);
		setSystemTime(new Date("2027-01-09T15:59:59Z"));
		// The first meal gives a website player the goals of the pack.
		await meal(player, pet.id);
		const set = await ChallengeSetModel.findOne({ name: PET_WEEK.name }).lean();
		const mine = await UserChallengeModel.find({
			setId: set?._id,
			userId: player.userId,
		}).lean();
		const missing = await ChallengeModel.find({
			_id: { $nin: mine.map((row) => row.challengeId) },
			setId: set?._id,
		}).lean();
		await UserChallengeModel.insertMany(
			missing.map((goal) => ({
				challengeId: goal._id,
				setId: set?._id,
				steamId: player.steamId,
				userId: player.userId,
			}))
		);
		await onlyLeft(player, "pet_feed", 2);
		await setFood(pet.id, 10);
		await Promise.allSettled([
			feed(player, pet.id, "bread"),
			feed(player, pet.id, "bread"),
		]);
		expect((await rowOf(player, "pet_feed"))?.status).toBe("completed");
		expect(await gemsPaid(player)).toEqual([500]);

		setSystemTime(new Date("2027-01-09T16:00:00Z"));
		await meal(player, pet.id);
		await startLiveSets();
		expect(await gemsPaid(player)).toEqual([500]);
		const treats = await held(player, petFoodFunction("robo_sandvich"));
		expect(treats).toHaveLength(2);
	});

	test("nobody gets a goal of it any more", async () => {
		await prepare();
		setSystemTime(new Date("2027-01-09T16:00:00Z"));
		await join(B);
		await startLiveSets();
		expect(await goalsOf(await playerOf(B))).toBe(0);
		const visitor = await makePlayer("too-late");
		const pet = await givePet(visitor);
		await meal(visitor, pet.id);
		expect(await goalsOf(visitor)).toBe(0);
	});
});

describe("the list in the game", () => {
	test("points never show on another challenge after it opened", async () => {
		await prepare();
		await join(A);
		const player = await playerOf(A);
		const [other = ""] = await otherCampaign(player, ["Zeta"]);
		const point = () => counters(A, { [`challenge:${other}`]: 1 });
		await clockTo("2027-01-02T15:58:00Z");
		expect(await namesInGame(A)).toEqual(["Zeta"]);
		point();
		expect(await shown()).toEqual({ "challenges.items.0.progress": "1" });

		// The game still has one; for the server there are five. It asks again.
		setSystemTime(new Date("2027-01-02T16:00:20Z"));
		await startLiveSets();
		expect(await goalsOf(player)).toBe(GOALS);
		const rev = await revOf();
		point();
		expect(await shown()).toEqual({});
		expect((await revOf()) > rev).toBe(true);
		expect((await namesInGame(A)).indexOf("Zeta")).toBe(GOALS);
		expect((await UserChallengeModel.findById(other).lean())?.progress).toBe(2);

		// With the new list the points go straight to the screen again.
		await revAt("2027-01-02T16:00:25Z");
		setSystemTime(new Date("2027-01-02T16:01:00Z"));
		point();
		expect(await shown()).toEqual({
			[`challenges.items.${GOALS}.progress`]: "3",
		});
	});

	test("points never show on another challenge after it ended", async () => {
		await prepare();
		await join(A);
		const player = await playerOf(A);
		// After the four goals by name.
		const [other = ""] = await otherCampaign(player, ["Zeta"]);
		const point = () => counters(A, { [`challenge:${other}`]: 1 });
		await clockTo("2027-01-09T15:58:00Z");
		expect((await namesInGame(A)).indexOf("Zeta")).toBe(GOALS);
		point();
		expect(await shown()).toEqual({
			[`challenges.items.${GOALS}.progress`]: "1",
		});

		// The game still has five; for the server there is one. It asks again.
		const rev = await revOf();
		setSystemTime(new Date("2027-01-09T16:00:20Z"));
		point();
		expect(await shown()).toEqual({});
		expect((await revOf()) > rev).toBe(true);
		expect(await namesInGame(A)).toEqual(["Zeta"]);
		expect((await UserChallengeModel.findById(other).lean())?.progress).toBe(2);

		// With the new list the points go straight to the screen again.
		await revAt("2027-01-09T16:00:25Z");
		setSystemTime(new Date("2027-01-09T16:01:00Z"));
		point();
		expect(await shown()).toEqual({ "challenges.items.0.progress": "3" });
	});

	test("minutes count for a player whose list has no place for the goal", async () => {
		await prepare();
		await join(A);
		const player = await playerOf(A);
		await wearPet(A);
		await otherCampaign(
			player,
			Array.from({ length: MAX_GAME_CHALLENGES }, (_, i) => `Other ${i}`),
			true
		);
		await clockTo("2027-01-05T10:00:00Z");
		const names = await namesInGame(A);
		expect(names).toHaveLength(MAX_GAME_CHALLENGES);
		expect(names).not.toContain("Walkies");
		played(60, 0);
		expect(await shown()).toEqual({});
		expect(await progressOf(player, "pet_play")).toBe(1);
	});

	test("minutes with a pet count on an idle server, as the goal says", async () => {
		await prepare();
		suite.sim = await createSimServer(suite.app, { tags: ["idle"] });
		await join(A);
		await wearPet(A);
		await clockTo("2027-01-05T10:00:00Z");
		played(60, 0);
		await suite.sim.flush();
		expect(await progressOf(await playerOf(A), "pet_play")).toBe(1);
	});
});

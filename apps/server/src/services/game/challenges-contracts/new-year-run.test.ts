// The New Year pack from its first to its last minute on its real dates, with
// the server's clock moved (#1684): it opens at 31 December 00:00 Singapore
// time, takes one of the fireworks shows, pays its bonus once, takes what was
// earned in the last minute but arrived later, and closes. What was paid stays.
import { afterEach, expect, setSystemTime, test } from "bun:test";
import { siteItemLegacyId } from "@hype/contracts/site-items";
import {
	ChallengeModel,
	ChallengeSetModel,
	InventoryItemModel,
	LawModuleModel,
	ProfileModel,
	StoreItemModel,
	UserChallengeModel,
} from "@hype/db";
import { ChallengesSectionSchema } from "@hype/game-contract";

import { startLiveSets } from "../../challenges/auto-start";
import { buildHub } from "../../challenges/hub";
import { NEWYEAR_SHOW } from "../../challenges/mode-modules";
import { ensureSeasonPack, NEW_YEAR_2027 } from "../../challenges/season-pack";
import { ensureSiteItems } from "../../inventory/site-items";
import { createSimServer } from "../testing/sim";
import {
	A,
	B,
	counters,
	type Id,
	join,
	resultOf,
	sectionOf,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";

setupSuite();
afterEach(() => {
	setSystemTime();
});

const POPPER = 3994;
const PARTY_PACK = 3998;
const CONFETTI = siteItemLegacyId({ id: "effect-confetti", source: "flair" });
const STEPS = NEW_YEAR_2027.challenges.length;

/** Moves the clock; the players leave before and are back on after it. */
async function clockTo(time: string, players: string[] = [A, B]) {
	for (const steamId of players) {
		suite.sim.disconnect(steamId);
	}
	await suite.sim.drain();
	setSystemTime(new Date(time));
	for (const steamId of players) {
		suite.sim.connect(steamId, undefined, suite.sim.now() - 15);
	}
	await suite.sim.drain();
	// The job that hands out a pack that has opened runs every minute.
	await startLiveSets();
}

/** What the game server is told to count for a player. */
async function counted(steamId: string) {
	const snap = await suite.sim.snapshot(steamId, { sections: ["challenges"] });
	return ChallengesSectionSchema.parse(sectionOf(snap, "challenges")).items;
}

async function rowOf(steamId: string, module: string): Promise<string> {
	const item = (await counted(steamId)).find((i) => i.module === module);
	if (!item) {
		throw new Error(`no ${module} contract for ${steamId}`);
	}
	return item.id;
}

const stored = (id: string) => UserChallengeModel.findById(id).lean();

/** Sends one point of a contract; true when the server took it. */
async function point(steamId: string, id: string): Promise<boolean> {
	const event = counters(steamId, { [`challenge:${id}`]: 1 });
	const { results } = await suite.sim.flush();
	return (
		resultOf<{ ignored: string[] }>(results.get(event)).ignored.length === 0
	);
}

/** Puts a contract one point before its goal, as hours of play would. */
async function almostDone(id: string) {
	const row = await stored(id);
	const goal = (await ChallengeModel.findById(row?.challengeId).lean())?.points;
	await UserChallengeModel.updateOne(
		{ _id: id },
		{ $set: { progress: (goal ?? 0) - 1 } }
	);
}

/** The pack on the player's contracts page. */
async function onPage(userId: Id) {
	const hub = await buildHub(userId);
	return hub.categories.flatMap((c) => c.sets)[0];
}

async function held(userId: Id, legacyId: number | null) {
	const item = await StoreItemModel.findOne({ legacyId }).lean();
	return await InventoryItemModel.countDocuments({ itemId: item?._id, userId });
}

/** Everything the finished pack pays, as the player holds it. */
async function paid(userId: Id) {
	const profile = await ProfileModel.findOne({ userId }).lean();
	return {
		confetti: await held(userId, CONFETTI),
		gems: profile?.gems ?? 0,
		partyPacks: await held(userId, PARTY_PACK),
		poppers: await held(userId, POPPER),
		xp: profile?.score ?? 0,
	};
}

/** The pack made on 24 December and two players on a server, a minute early. */
async function minuteBefore() {
	setSystemTime(new Date("2026-12-24T12:00:00Z"));
	suite.sim = await createSimServer(suite.app);
	await LawModuleModel.insertMany(
		NEW_YEAR_2027.challenges.map(({ module }) => ({ code: module }))
	);
	await StoreItemModel.insertMany([
		{ legacyId: 2302, name: "XP", type: "Display" },
		{ legacyId: 2303, name: "Gems", type: "Display" },
		{ legacyId: POPPER, name: "Party Popper", type: "Miscellaneous" },
		{ legacyId: PARTY_PACK, name: "Party Pack", type: "Miscellaneous" },
	]);
	await ensureSiteItems();
	expect(await ensureSeasonPack(NEW_YEAR_2027)).toMatchObject({
		created: true,
	});
	const users = { a: await join(A), b: await join(B) };
	await clockTo("2026-12-30T15:59:00Z");
	return users;
}

test("the whole pack: opens, takes a show, pays once, closes, and what was paid stays", async () => {
	const { a, b } = await minuteBefore();
	const nothing = await paid(a);

	// 30 December 23:59 in Singapore: shown, locked, handed to nobody.
	expect(await counted(A)).toEqual([]);
	expect((await onPage(a))?.challenges.map((c) => c.locked)).toEqual(
		new Array(STEPS).fill(true)
	);

	// Midnight: open for both, with all six contracts.
	await clockTo("2026-12-30T16:00:00Z");
	expect(await counted(A)).toHaveLength(STEPS);
	expect(await counted(B)).toHaveLength(STEPS);
	expect((await onPage(a))?.buckets).toEqual(["active"]);
	expect(await point(B, await rowOf(B, "kill"))).toBe(true);

	// A minute before the first midnight on Earth there is no show yet.
	const show = await rowOf(A, NEWYEAR_SHOW);
	await clockTo("2026-12-31T09:59:00Z");
	expect(await point(A, show)).toBe(false);
	expect(await stored(show)).toMatchObject({ progress: 0, status: "active" });

	// Midnight in Singapore: the show counts and finishes its contract.
	await clockTo("2026-12-31T16:05:00Z");
	expect(await point(A, show)).toBe(true);
	expect(await stored(show)).toMatchObject({
		progress: 1,
		status: "completed",
	});

	// The others but one are finished on New Year's Day. No bonus yet.
	await clockTo("2027-01-01T10:30:00Z");
	const last = await rowOf(A, "play_time");
	for (const module of ["kill", "assist", "play_round", "play_wave"]) {
		// biome-ignore lint/performance/noAwaitInLoops: one contract after the other, as in play
		const id = await rowOf(A, module);
		await almostDone(id);
		expect(await point(A, id)).toBe(true);
		expect((await stored(id))?.status).toBe("completed");
	}
	expect(await paid(a)).toEqual(nothing);

	// The last minute is played at 15:59. The API is away, so it arrives after
	// the end; the answer to that is lost too and the server sends it again.
	await clockTo("2027-01-02T15:59:00Z");
	await almostDone(last);
	const event = counters(A, { [`challenge:${last}`]: 1 });
	setSystemTime(new Date("2027-01-02T16:01:00Z"));
	await suite.sim.flush({ dropResponse: true });
	const again = await suite.sim.flush();
	expect(again.results.get(event)?.status).toBe("duplicate");
	expect((await stored(last))?.status).toBe("completed");
	const bonus = {
		confetti: 1,
		gems: nothing.gems + 1000,
		partyPacks: 1,
		poppers: 3,
		xp: nothing.xp + 20_000,
	};
	expect(await paid(a)).toEqual(bonus);

	// Over: nothing counts any more, for nobody.
	const late = await UserChallengeModel.findOne({
		userId: b,
		progress: 1,
	}).lean();
	expect(await point(B, String(late?._id))).toBe(false);
	expect(await counted(A)).toEqual([]);
	expect(await counted(B)).toEqual([]);

	// Days later: the finished pack and all of its rewards are still there, and
	// who did not finish it sees it as ended with the progress they made.
	await clockTo("2027-01-05T12:00:00Z");
	expect(await paid(a)).toEqual(bonus);
	expect((await onPage(a))?.buckets).toEqual(["completed"]);
	const ended = await onPage(b);
	expect(ended).toMatchObject({ buckets: ["expired"], expired: true });
	expect((await stored(String(late?._id)))?.progress).toBe(1);
}, 90_000);

test("a player who comes on the last day still gets the whole pack", async () => {
	await minuteBefore();
	suite.sim.disconnect(B);
	await clockTo("2027-01-02T15:00:00Z", [A]);
	await join(B);
	await startLiveSets();
	expect(await counted(B)).toHaveLength(STEPS);
	// The fireworks are over by then: that contract can not be finished.
	expect(await point(B, await rowOf(B, NEWYEAR_SHOW))).toBe(false);
	const set = await ChallengeSetModel.findOne({
		seasonKey: NEW_YEAR_2027.key,
	}).lean();
	expect(set?.enabled).toBe(true);
});

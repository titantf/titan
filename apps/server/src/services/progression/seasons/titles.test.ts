// Season-end titles (#473, ./titles.ts): the best placement's title once per
// season and player, only after the payout, and none for a skipped place.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	InventoryItemModel,
	mongoose,
	NotificationModel,
	PostModel,
	SeasonModel,
	SeasonRewardModel,
	StoreItemModel,
	TitleGrantModel,
	UserModel,
} from "@hype/db";

import { seasonRolloverJob } from "../../../jobs/pkg-progression";
import { ensureTitleDefinition, revokeGrant } from "../../titles/grants";
import { FREEZE_GRACE_MS } from "./freeze";
import {
	give,
	makePlayer,
	S1_END,
	setupSeasonsDatabase,
} from "./seasons.fixtures";
import {
	grantSeasonTitles,
	type SeasonTitlesResult,
	seasonTitleOf,
	seasonTitlesMarker,
} from "./titles";

setupSeasonsDatabase();

const AFTER_END = new Date(S1_END.getTime() + FREEZE_GRACE_MS);
/** The payout's chest items, by legacy id. */
const CHESTS = [2518, 2517, 2516, 2515];

const markers = () =>
	mongoose.connection.collection<{ _id: string }>("data_migrations");
const marked = (season: number) =>
	markers().countDocuments({ _id: seasonTitlesMarker(season) });

async function account(user: Record<string, unknown> = {}) {
	const p = await makePlayer();
	await UserModel.create({
		_id: p.userId,
		email: `${p.steamId}@steam.invalid`,
		name: `user-${p.steamId}`,
		steamId: p.steamId,
		...user,
	});
	return p;
}

type Player = Awaited<ReturnType<typeof account>>;

const runJob = async (startedAt: Date) =>
	(await seasonRolloverJob.run({
		alert: async () => undefined,
		log: () => undefined,
		name: "season-rollover",
		signal: new AbortController().signal,
		startedAt,
		trigger: "manual",
	})) as { titles: SeasonTitlesResult[] };

const keysOf = async (p: Player | undefined) =>
	(await TitleGrantModel.find({ userId: p?.userId }).lean()).map((g) => g.key);

/** A frozen, paid Season 1 with one paid row per rank. */
async function paidSeason(ranks: number[]): Promise<Player[]> {
	await SeasonModel.create({
		endsAt: S1_END,
		frozenAt: AFTER_END,
		name: "Season 1",
		number: 1,
		rewardsPaidAt: AFTER_END,
		startsAt: new Date("2026-11-01T00:00:00Z"),
		status: "frozen",
	});
	const players: Player[] = [];
	for (const rank of ranks) {
		// biome-ignore lint/performance/noAwaitInLoops: created in order of rank
		const p = await account();
		await SeasonRewardModel.create({
			rank,
			season: 1,
			status: "paid",
			steamId: p.steamId,
			userId: p.userId,
		});
		players.push(p);
	}
	return players;
}

describe("season-end titles", () => {
	beforeAll(async () => {
		await Promise.all(
			[TitleGrantModel, UserModel, InventoryItemModel, StoreItemModel].map(
				(m) => m.init()
			)
		);
	});

	beforeEach(async () => {
		await Promise.all([
			UserModel.deleteMany({}),
			StoreItemModel.deleteMany({}),
			InventoryItemModel.deleteMany({}),
			NotificationModel.deleteMany({}),
			PostModel.deleteMany({}),
			TitleGrantModel.deleteMany({}),
			markers().deleteMany({}),
		]);
	});

	test("the places and their titles", () => {
		const text = (rank: number) => seasonTitleOf(3, rank)?.text ?? null;
		expect([1, 2, 10, 11, 100, 101].map(text)).toEqual([
			"Season 3 Champion",
			"Season 3 Top 10",
			"Season 3 Top 10",
			"Season 3 Top 100",
			"Season 3 Top 100",
			null,
		]);
		expect(seasonTitleOf(3, 1)?.key).toBe("season.3.top1");
	});

	test("the rollover job gives them after the payout, once", async () => {
		await StoreItemModel.create(
			CHESTS.map((legacyId) => ({
				legacyId,
				name: `Chest ${legacyId}`,
				type: "chest",
			}))
		);
		const first = await account();
		const banned = await account({ banned: true });
		const third = await account();
		await give(first, 9000);
		await give(banned, 7000);
		await give(third, 5000);

		// Ended, but inside the grace: no title yet.
		const early = await runJob(new Date(S1_END.getTime() + 60_000));
		expect(early.titles).toEqual([]);
		expect(await TitleGrantModel.countDocuments({})).toBe(0);

		const done = await runJob(AFTER_END);
		expect(done.titles).toEqual([{ failed: 0, granted: 2, season: 1 }]);
		expect(await keysOf(first)).toEqual(["season.1.top1"]);
		expect(await keysOf(third)).toEqual(["season.1.top10"]);
		expect(await keysOf(banned)).toEqual([]);
		const item = await StoreItemModel.findOne({
			titleKey: "season.1.top1",
		}).lean();
		expect(item).toMatchObject({
			name: "Title: Season 1 Champion",
			quality: "Legendary",
			type: "Player Title",
		});
		expect(
			await InventoryItemModel.countDocuments({
				itemId: item?._id,
				userId: first.userId,
			})
		).toBe(1);

		const again = await runJob(new Date(AFTER_END.getTime() + 300_000));
		expect(again.titles).toEqual([]);
		expect(await TitleGrantModel.countDocuments({})).toBe(2);
		expect(
			await NotificationModel.countDocuments({ type: "title.granted" })
		).toBe(2);
	});

	test("a run without its marker gives nobody a second copy", async () => {
		const [first, tenth, last] = await paidSeason([1, 10, 100]);
		expect(await grantSeasonTitles()).toEqual([
			{ failed: 0, granted: 3, season: 1 },
		]);
		expect(await keysOf(last)).toEqual(["season.1.top100"]);
		// One that was taken back stays taken back.
		expect(
			await revokeGrant({
				key: "season.1.top10",
				userId: String(tenth?.userId),
			})
		).toBe(true);
		await markers().deleteMany({});
		expect(await grantSeasonTitles()).toEqual([
			{ failed: 0, granted: 0, season: 1 },
		]);
		expect(await keysOf(first)).toEqual(["season.1.top1"]);
		expect(await TitleGrantModel.countDocuments({})).toBe(3);
	});

	test("a stopped run leaves the rest to the next one", async () => {
		await paidSeason([1, 2]);
		const stopped = new AbortController();
		stopped.abort();
		expect(await grantSeasonTitles({ signal: stopped.signal })).toEqual([]);
		expect(await marked(1)).toBe(0);
		expect(await grantSeasonTitles()).toEqual([
			{ failed: 0, granted: 2, season: 1 },
		]);
		expect(await marked(1)).toBe(1);
	});

	test("a title item staff made or renamed keeps its name", async () => {
		await paidSeason([1]);
		await ensureTitleDefinition({
			color: "FFFFFF",
			key: "season.1.top1",
			text: "First Champion",
		});
		await grantSeasonTitles();
		const items = await StoreItemModel.find({
			titleKey: "season.1.top1",
		}).lean();
		expect(items.map((i) => i.name)).toEqual(["Title: First Champion"]);
	});
});

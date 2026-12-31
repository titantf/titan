// Robot raids on guild land: which rows they come to, what a run adds, the
// reward of a row that held, the damage on one that did not, and the weekly
// guild leaderboard. The fight itself is Farm defence's (defence.test.ts).
import { beforeEach, describe, expect, test } from "bun:test";
import { FARM_RULES } from "@hype/contracts/farm-catalog";
import { DEFENCE_ERRORS } from "@hype/contracts/farm-defence";
import {
	defenceDay,
	defenceDayEndsAt,
} from "@hype/contracts/farm-defence-rules";
import {
	GUILD_LAND,
	GUILD_UPKEEP_MS,
	guildCrop,
} from "@hype/contracts/farm-guild-land-rules";
import { RAID, raidDamage, raidSeed } from "@hype/contracts/farm-raid-rules";
import {
	FarmDefenceBestModel,
	FarmGuildPlotModel,
	FarmRaidDefenderModel,
	FarmRaidModel,
	FarmWeekModel,
	GuildMemberModel,
	mongoose,
	NotificationModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { setupTestDb } from "../commerce/test-helpers";
import { failOnCall } from "../market/testing/failpoint";
import { finishDefence, startDefence } from "./defence-runs";
import { playDefence } from "./defence-test-helpers";
import { buyGuildPlot, plantGuildCrop, waterGuildCrop } from "./guild-land";
import { collectRaidRewards, farmRaids } from "./raid-state";
import { countRaidRun, raidToDefend, runFarmRaids } from "./raids";
import {
	at,
	creditsOf,
	DAY_MS,
	guildCrew,
	ledger,
	opts,
	plotOf,
	stock,
	T0,
	UNLUCKY,
} from "./test-helpers";

setupTestDb("farm-raids");

/** The day after the land was bought: its first raid. */
const RAID_DAY = at(DAY_MS);
const DAY = defenceDay(RAID_DAY);
const DAY_END = defenceDayEndsAt(RAID_DAY);
/** When the raid's result is final. */
const AFTER = new Date(DAY_END.getTime() + RAID.graceMs);

type Crew = Awaited<ReturnType<typeof guildCrew>>;
type Player = Crew["owner"];

/** A crew that bought plot `number` at `now`. */
async function settled(number: number, now = T0): Promise<Crew> {
	const team = await guildCrew(GUILD_LAND.priceCents);
	await buyGuildPlot(team.owner.id, number, opts(now));
	return team;
}

/** Counts a run of `waves` waves in the raid on the player's row. */
async function hold(p: Player, waves: number, now = RAID_DAY) {
	const { guildId, raid } = await raidToDefend(p.userId, DAY, RAID_DAY);
	return await withTransaction((session) =>
		countRaidRun(
			{ now, rng: UNLUCKY, session, source: "web" },
			{ guildId, raidId: raid._id, userId: p.userId },
			waves
		)
	);
}

const notesOf = (p: Player, type: string) =>
	NotificationModel.countDocuments({ recipientId: p.userId, type });

beforeEach(async () => {
	await Promise.all([
		FarmGuildPlotModel.deleteMany({}),
		FarmRaidModel.deleteMany({}),
		FarmRaidDefenderModel.deleteMany({}),
	]);
});

describe("the raids of a day", () => {
	test("come once to every row with land from before the day", async () => {
		await Promise.all([settled(1), settled(6), settled(7)]);
		expect(await runFarmRaids(T0)).toEqual({ opened: 0, settled: 0 });
		expect(await runFarmRaids(RAID_DAY)).toEqual({ opened: 2, settled: 0 });
		expect(await runFarmRaids(RAID_DAY)).toEqual({ opened: 0, settled: 0 });
		const { rows } = await farmRaids(null, RAID_DAY);
		expect(
			rows.map(({ goal, guilds, row }) => [row, guilds.length, goal])
		).toEqual([
			[1, 2, 2 * RAID.goalPerGuild],
			[2, 1, RAID.goalPerGuild],
		]);
	});

	test("say who can defend which row", async () => {
		const team = await settled(8);
		const before = await farmRaids(team.member.userId, RAID_DAY);
		expect(before.me).toEqual({ canDefend: false, row: 2, waves: 0 });
		await runFarmRaids(RAID_DAY);
		const now = await farmRaids(team.member.userId, RAID_DAY);
		expect(now.me).toEqual({ canDefend: true, row: 2, waves: 0 });
		const landless = await guildCrew(0);
		expect((await farmRaids(landless.owner.userId, RAID_DAY)).me).toBeNull();
	});
});

describe("defending a row", () => {
	test("a run is played on the row's waves and counts for the raid only", async () => {
		const { member } = await settled(3);
		await runFarmRaids(RAID_DAY);
		const run = await startDefence(
			member.id,
			{ day: DAY, mode: "raid" },
			{ now: RAID_DAY }
		);
		expect(run).toMatchObject({ day: DAY, mode: "raid" });
		expect(run.seed).toBe(raidSeed(DAY, 1));
		const { input, ms } = playDefence(run.seed, DAY, 3);
		const now = new Date(RAID_DAY.getTime() + ms);
		const result = await finishDefence(member.id, run.id, input, {
			now,
			rng: UNLUCKY,
		});
		expect(result.raid).toEqual({
			added: 3,
			goal: RAID.goalPerGuild,
			held: false,
			row: 1,
			waves: 3,
		});
		expect(result.raidMissed).toBe(false);
		expect(result.daily).toBeNull();
		expect(result.goals.reached).toBe(0);
		expect(result.allTime?.waves).toBe(3);
		expect(
			await FarmDefenceBestModel.countDocuments({
				day: DAY,
				userId: member.userId,
			})
		).toBe(0);
	});

	test("only what beats the player's best of the day is added", async () => {
		const { member, officer } = await settled(3);
		await runFarmRaids(RAID_DAY);
		expect(await hold(member, 4)).toMatchObject({ added: 4, waves: 4 });
		expect(await hold(member, 3)).toMatchObject({ added: 0, waves: 4 });
		expect(await hold(member, 6)).toMatchObject({ added: 2, waves: 6 });
		expect(await hold(officer, 1)).toMatchObject({ added: 1, waves: 7 });
		expect((await farmRaids(member.userId, RAID_DAY)).me?.waves).toBe(6);
	});

	test("needs guild land with a raid, today, and only one row a day", async () => {
		const team = await settled(3);
		const start = (p: Player, day = DAY, now = RAID_DAY) =>
			startDefence(p.id, { day, mode: "raid" }, { now });
		await expect(start(team.member)).rejects.toMatchObject({
			code: DEFENCE_ERRORS.raidClosed,
		});
		await runFarmRaids(RAID_DAY);
		await expect(start(team.member, DAY - 1)).rejects.toMatchObject({
			code: DEFENCE_ERRORS.dayClosed,
		});
		const landless = await guildCrew(0);
		await expect(start(landless.owner)).rejects.toMatchObject({
			code: "NO_GUILD_LAND",
		});
		await hold(team.member, 2);
		// The same player in a guild on another row.
		const other = await settled(20);
		await runFarmRaids(RAID_DAY);
		await GuildMemberModel.updateOne(
			{ userId: team.member.userId },
			{ $set: { guildId: other.guild._id } }
		);
		await expect(start(team.member)).rejects.toMatchObject({
			code: DEFENCE_ERRORS.raidElsewhere,
		});
		expect((await farmRaids(team.member.userId, RAID_DAY)).me).toEqual({
			canDefend: false,
			row: 4,
			waves: 0,
		});
	});

	test("land bought on the day of a raid waits for the next one", async () => {
		await settled(3);
		await runFarmRaids(RAID_DAY);
		const late = await guildCrew(GUILD_LAND.priceCents);
		await buyGuildPlot(late.owner.id, 4, opts(RAID_DAY));
		await expect(hold(late.member, 5)).rejects.toMatchObject({
			code: DEFENCE_ERRORS.raidClosed,
		});
		expect((await farmRaids(late.member.userId, RAID_DAY)).me).toBeNull();
	});

	test("a run that comes in after the raid is over adds nothing", async () => {
		const { member } = await settled(3);
		await runFarmRaids(RAID_DAY);
		const late = new Date(AFTER.getTime() - 1);
		expect(await hold(member, 2, late)).toMatchObject({ added: 2 });
		expect(await hold(member, 5, AFTER)).toBeNull();
	});

	test("the answer to a run that is too late says it did not count (#6087)", async () => {
		const { member } = await settled(3);
		await runFarmRaids(RAID_DAY);
		const run = await startDefence(
			member.id,
			{ day: DAY, mode: "raid" },
			{ now: new Date(DAY_END.getTime() - 60 * 60_000) }
		);
		const { input } = playDefence(run.seed, DAY, 3);
		const result = await finishDefence(member.id, run.id, input, {
			now: AFTER,
			rng: UNLUCKY,
		});
		expect(result).toMatchObject({ raid: null, raidMissed: true, waves: 3 });
	});
});

describe("a row that holds", () => {
	test("pays everyone who held enough waves, once", async () => {
		const { member, officer, owner } = await settled(3);
		await runFarmRaids(RAID_DAY);
		await hold(owner, RAID.minWaves - 1);
		await hold(officer, RAID.minWaves);
		expect(await hold(member, RAID.goalPerGuild)).toMatchObject({ held: true });
		// The officer hears of it; the member saw it, the owner held too few.
		expect(await notesOf(officer, "guild.raid_held")).toBe(1);
		expect(await notesOf(member, "guild.raid_held")).toBe(0);
		expect(await notesOf(owner, "guild.raid_held")).toBe(0);

		const { rewardCents, rewardSeeds } = RAID;
		expect((await farmRaids(member.userId, RAID_DAY)).reward).toEqual({
			cents: rewardCents,
			payCents: rewardCents,
			seeds: rewardSeeds,
		});
		const before = await creditsOf(member.userId);
		const paid = await collectRaidRewards(member.id, opts(RAID_DAY));
		expect(paid.creditsCents).toBe(rewardCents);
		expect(paid.seeds).toHaveLength(rewardSeeds);
		expect(paid.state.reward.cents).toBe(0);
		expect(await creditsOf(member.userId)).toBe(before + rewardCents);
		expect(await ledger(member.userId, "farm.raid")).toHaveLength(1);
		const bag = (await plotOf(member.userId))?.seeds as Record<string, number>;
		expect(bag[paid.seeds[0] ?? ""]).toBeGreaterThanOrEqual(1);
		for (const p of [member, owner]) {
			// biome-ignore lint/performance/noAwaitInLoops: one player after the other
			await expect(
				collectRaidRewards(p.id, opts(RAID_DAY))
			).rejects.toMatchObject({ code: "NOTHING_TO_COLLECT" });
		}

		// Whoever holds enough later that day is paid as well.
		expect(await hold(owner, RAID.minWaves)).toMatchObject({
			added: 1,
			held: true,
		});
		const later = await collectRaidRewards(owner.id, opts(RAID_DAY));
		expect(later.creditsCents).toBe(rewardCents);
	});

	test("a reward the week's limit holds back does not stop the next one", async () => {
		const { guild, member } = await guildCrew(0);
		const held = (day: number, rewardAt: Date) =>
			FarmRaidDefenderModel.create({
				day,
				guildId: guild._id,
				raidId: new mongoose.Types.ObjectId(),
				rewardAt,
				row: 1,
				userId: member.userId,
				waves: RAID.minWaves,
				week: "2026-11-30",
			});
		const paidIn = (week: string, paidCents: number) =>
			FarmWeekModel.create({ paidCents, userId: member.userId, week });
		const { rewardCents, rewardSeeds } = RAID;
		await paidIn("2026-11-30", FARM_RULES.weeklyCapCents);
		await held(DAY - 1, T0);
		const first = await collectRaidRewards(member.id, opts(T0));
		expect(first.creditsCents).toBe(0);
		expect(first.seeds).toHaveLength(rewardSeeds);

		await held(DAY, RAID_DAY);
		const second = await collectRaidRewards(member.id, opts(RAID_DAY));
		expect(second.seeds).toHaveLength(rewardSeeds);
		expect(second.state.reward).toMatchObject({
			cents: 2 * rewardCents,
			seeds: 0,
		});

		// A week with room for a part of the first one only.
		await paidIn("2026-12-07", FARM_RULES.weeklyCapCents - 100);
		const later = await collectRaidRewards(member.id, opts(at(7 * DAY_MS)));
		expect(later.creditsCents).toBe(100);
		expect(later.state.reward.cents).toBe(2 * rewardCents - 100);
	});

	test("two runs that reach the goal at once hold it once", async () => {
		const { member, officer } = await settled(3);
		await runFarmRaids(RAID_DAY);
		const each = Math.ceil(RAID.goalPerGuild / 2);
		const results = await Promise.all([
			hold(member, each),
			hold(officer, each),
		]);
		expect(results.filter((r) => r?.held)).toHaveLength(1);
		const { rows } = await farmRaids(null, RAID_DAY);
		expect(rows[0]).toMatchObject({ held: true, waves: 2 * each });
		const [one, two] = await Promise.all(
			[member, officer].map((p) => farmRaids(p.userId, RAID_DAY))
		);
		expect(one?.reward.cents).toBe(RAID.rewardCents);
		expect(two?.reward.cents).toBe(RAID.rewardCents);
	});

	test("keeps its crops", async () => {
		const { guild, member, officer } = await settled(3);
		await plantGuildCrop(officer.id, "corn", opts(T0));
		await stock(member.userId, { drips: 100 }, T0);
		await waterGuildCrop(member.id, "all", opts(T0));
		await runFarmRaids(RAID_DAY);
		await hold(member, RAID.goalPerGuild);
		expect(await runFarmRaids(AFTER)).toMatchObject({ settled: 1 });
		const plot = await FarmGuildPlotModel.findOne({
			guildId: guild._id,
		}).lean();
		expect(plot?.crop?.water).toBe(100);
	});
});

describe("a row that does not hold", () => {
	/** Corn with 100 drips, planted at `plantedAt`, after a lost raid. */
	async function lost(water: number, plantedAt = T0) {
		const team = await settled(3);
		await plantGuildCrop(team.officer.id, "corn", opts(T0));
		await FarmGuildPlotModel.updateOne(
			{ guildId: team.guild._id },
			{ $set: { "crop.plantedAt": plantedAt, "crop.water": water } }
		);
		await runFarmRaids(RAID_DAY);
		await hold(team.member, RAID.goalPerGuild - 1);
		expect((await runFarmRaids(new Date(AFTER.getTime() - 1))).settled).toBe(0);
		expect((await runFarmRaids(AFTER)).settled).toBe(1);
		expect((await runFarmRaids(AFTER)).settled).toBe(0);
		const plot = await FarmGuildPlotModel.findOne({
			guildId: team.guild._id,
		}).lean();
		return { ...team, water: plot?.crop?.water };
	}

	test("loses part of an unripe crop once and pays nobody", async () => {
		const { member, officer, water } = await lost(100);
		expect(water).toBe(100 - raidDamage(100));
		expect(await notesOf(officer, "guild.raid_lost")).toBe(1);
		expect(await notesOf(member, "guild.raid_lost")).toBe(0);
		expect((await farmRaids(member.userId, AFTER)).reward.cents).toBe(0);
	});

	test("keeps a ripe crop and one planted after the day", async () => {
		const ripe = guildCrop("corn").water;
		expect((await lost(ripe)).water).toBe(ripe);
		await FarmGuildPlotModel.deleteMany({});
		await FarmRaidModel.deleteMany({});
		expect((await lost(100, DAY_END)).water).toBe(100);
	});

	test("spares the crop on land bought again that day (#4623)", async () => {
		const { guild, officer, owner } = await guildCrew(
			2 * GUILD_LAND.priceCents
		);
		await buyGuildPlot(owner.id, 3, opts(T0));
		// The raid opens while the land is still paid for; then it runs out.
		const lapsed = at(GUILD_UPKEEP_MS);
		expect(await runFarmRaids(new Date(lapsed.getTime() - 1))).toMatchObject({
			opened: 1,
		});
		await buyGuildPlot(owner.id, 9, opts(lapsed));
		await plantGuildCrop(officer.id, "corn", opts(lapsed));
		await FarmGuildPlotModel.updateOne(
			{ guildId: guild._id },
			{ $set: { "crop.water": 100 } }
		);
		const after = new Date(defenceDayEndsAt(lapsed).getTime() + RAID.graceMs);
		expect((await runFarmRaids(after)).settled).toBe(1);
		const plot = await FarmGuildPlotModel.findOne({
			guildId: guild._id,
		}).lean();
		expect(plot?.number).toBe(9);
		expect(plot?.crop?.water).toBe(100);
		expect(await notesOf(officer, "guild.raid_lost")).toBe(0);
	});

	test("one that cannot be settled stops neither the others nor today's raids (#4031)", async () => {
		// A month on: the days before the first challenge all have number 1.
		const bought = at(30 * DAY_MS);
		const raidDay = at(31 * DAY_MS);
		const after = new Date(defenceDayEndsAt(raidDay).getTime() + RAID.graceMs);
		const teams = [await settled(1, bought), await settled(7, bought)];
		await Promise.all(
			teams.map(({ officer }) =>
				plantGuildCrop(officer.id, "corn", opts(bought))
			)
		);
		await FarmGuildPlotModel.updateMany({}, { $set: { "crop.water": 100 } });
		expect((await runFarmRaids(raidDay)).opened).toBe(2);
		const armed = failOnCall(NotificationModel, "insertMany");
		try {
			await expect(runFarmRaids(after)).rejects.toThrow(
				"1 farm raids could not be settled"
			);
		} finally {
			armed.restore();
		}
		const open = (day: number) =>
			FarmRaidModel.countDocuments({ day, settledAt: null });
		expect(await open(defenceDay(raidDay))).toBe(1);
		expect(await open(defenceDay(after))).toBe(2);
		expect(await runFarmRaids(after)).toEqual({ opened: 0, settled: 1 });
		const plots = await FarmGuildPlotModel.find({}).lean();
		expect(plots.map((plot) => plot.crop?.water)).toEqual([
			100 - raidDamage(100),
			100 - raidDamage(100),
		]);
	});
});

test("the week's leaderboard adds up a guild's waves", async () => {
	const [first, second] = await Promise.all([settled(1), settled(13)]);
	await runFarmRaids(RAID_DAY);
	await hold(first.member, 5);
	await hold(second.member, 4);
	await hold(second.officer, 3);
	const { week } = await farmRaids(first.owner.userId, RAID_DAY);
	expect(
		week.rows.map(({ defenders, guild, rank, waves }) => [
			rank,
			guild.tag,
			waves,
			defenders,
		])
	).toEqual([
		[1, second.guild.tag, 7, 2],
		[2, first.guild.tag, 5, 1],
	]);
	expect(week.mine?.rank).toBe(2);
	expect(week.last).toBeNull();
	const next = await farmRaids(null, at(8 * DAY_MS));
	expect(next.week.rows).toHaveLength(0);
	expect(next.week.last?.guild.tag).toBe(second.guild.tag);
	const landless = await guildCrew(0);
	expect(
		(await farmRaids(landless.owner.userId, RAID_DAY)).week.mine
	).toBeNull();
});

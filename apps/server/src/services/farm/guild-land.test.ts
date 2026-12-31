// Guild land: one plot for a guild, the upkeep that keeps it, one big crop
// the members water together, and each member's share of it. Who may do what
// over HTTP is in routes/farm-guild-land.routes.test.ts.
import { describe, expect, test } from "bun:test";
import { FARM_RULES } from "@hype/contracts/farm-catalog";
import {
	GUILD_LAND,
	GUILD_UPKEEP_MS,
	guildCrop,
	guildCropPay,
} from "@hype/contracts/farm-guild-land-rules";
import {
	FarmGuildPlotModel,
	FarmGuildShareModel,
	FarmWeekModel,
	GuildMemberModel,
	mongoose,
	NotificationModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { race, setupTestDb } from "../commerce/test-helpers";
import {
	buyGuildPlot,
	collectGuildShares,
	payGuildUpkeep,
	plantGuildCrop,
	waterGuildCrop,
} from "./guild-land";
import { guildLandMap, myGuildLand } from "./guild-land-state";
import { dropGuildPlots, runGuildLandUpkeep } from "./guild-plots";
import {
	at,
	creditsOf,
	DAY_MS,
	guildCrew,
	ledger,
	opts,
	player,
	plotOf,
	stock,
	T0,
} from "./test-helpers";

setupTestDb("farm-guild-land");

const { priceCents, upkeepCents } = GUILD_LAND;
const CORN = guildCrop("corn");

type Player = Awaited<ReturnType<typeof player>>;
let plots = 0;

/** A crew with money to spend. */
const crew = (credits = priceCents + 10 * upkeepCents) => guildCrew(credits);

/** The next plot no test has used. */
function freshPlot(): number {
	plots += 1;
	return plots;
}

/** A crew with land, bought at T0. */
async function settled() {
	const team = await crew();
	const number = freshPlot();
	await buyGuildPlot(team.owner.id, number, opts(T0));
	return { ...team, number };
}

/** Fills the player's tank to `drips` and pours all of it. */
async function pour(p: Player, drips: number, now = T0) {
	await stock(p.userId, { drips }, now);
	return await waterGuildCrop(p.id, "all", opts(now));
}

/** Corn on the crew's land, brought to `left` drips short of ripe. */
async function growing(left: number) {
	const team = await settled();
	await plantGuildCrop(team.officer.id, "corn", opts(T0));
	const poured = CORN.water - left;
	if (poured > 0) {
		await pour(team.officer, poured);
	}
	return { ...team, poured };
}

const notesOf = (p: Player, type: string) =>
	NotificationModel.countDocuments({ recipientId: p.userId, type });

describe("buying land", () => {
	test("takes the price once and puts the guild on the map for a week", async () => {
		const { guild, member, officer } = await crew(priceCents);
		const number = freshPlot();
		const bought = await buyGuildPlot(officer.id, number, opts(T0));
		expect(bought.costCents).toBe(priceCents);
		expect(bought.balanceCents).toBe(0);
		expect(await ledger(officer.userId, "farm.guild_plot_buy")).toHaveLength(1);
		const { plot } = await myGuildLand(member.userId, T0);
		expect(plot?.number).toBe(number);
		expect(plot?.paidUntil).toBe(at(GUILD_UPKEEP_MS).toISOString());
		const map = await guildLandMap(T0);
		expect(map.plots).toHaveLength(GUILD_LAND.plots);
		expect(map.plots[number - 1]?.guild?.tag).toBe(guild.tag);
	});

	test("a guild owns one plot and a plot has one guild", async () => {
		const mine = await settled();
		await expect(
			buyGuildPlot(mine.officer.id, freshPlot(), opts(T0))
		).rejects.toMatchObject({ code: "GUILD_LAND_OWNED", status: 409 });
		const other = await crew();
		await expect(
			buyGuildPlot(other.owner.id, mine.number, opts(T0))
		).rejects.toMatchObject({ code: "GUILD_PLOT_TAKEN", status: 409 });
		expect(await creditsOf(other.owner.userId)).toBe(
			priceCents + 10 * upkeepCents
		);
	});

	test("two guilds that press at once: one gets it, one pays", async () => {
		const [a, b] = await Promise.all([crew(priceCents), crew(priceCents)]);
		const number = freshPlot();
		const { failed, ok } = await race(2, (i) =>
			buyGuildPlot((i === 0 ? a : b).owner.id, number, opts(T0))
		);
		expect(ok).toHaveLength(1);
		expect(failed).toHaveLength(1);
		const left =
			(await creditsOf(a.owner.userId)) + (await creditsOf(b.owner.userId));
		expect(left).toBe(priceCents);
	});

	test("needs the credits and a guild", async () => {
		const poor = await crew(priceCents - 1);
		const number = freshPlot();
		await expect(
			buyGuildPlot(poor.owner.id, number, opts(T0))
		).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
		expect(await FarmGuildPlotModel.exists({ number })).toBeNull();
		const alone = await player(priceCents);
		await expect(
			buyGuildPlot(alone.id, number, opts(T0))
		).rejects.toMatchObject({ code: "NO_GUILD", status: 403 });
	});
});

describe("upkeep", () => {
	test("any member adds a week, up to four weeks ahead", async () => {
		const { member } = await settled();
		for (let weeks = 2; weeks <= GUILD_LAND.maxWeeksAhead; weeks += 1) {
			const paidUntil = at((weeks - 1) * GUILD_UPKEEP_MS).toISOString();
			// biome-ignore lint/performance/noAwaitInLoops: weeks are paid one after the other
			const paid = await payGuildUpkeep(member.id, paidUntil, opts(T0));
			expect(paid.costCents).toBe(upkeepCents);
			expect(paid.state.plot?.paidUntil).toBe(
				at(weeks * GUILD_UPKEEP_MS).toISOString()
			);
		}
		const { plot } = await myGuildLand(member.userId, T0);
		expect(plot?.canPayUpkeep).toBe(false);
		await expect(
			payGuildUpkeep(member.id, plot?.paidUntil ?? "", opts(T0))
		).rejects.toMatchObject({ code: "GUILD_UPKEEP_PAID" });
	});

	test("two members who press at once pay for one week", async () => {
		const { member, officer } = await settled();
		const paidUntil = at(GUILD_UPKEEP_MS).toISOString();
		const { ok } = await race(2, (i) =>
			payGuildUpkeep((i === 0 ? member : officer).id, paidUntil, opts(T0))
		);
		expect(ok).toHaveLength(1);
		const { plot } = await myGuildLand(member.userId, T0);
		expect(plot?.paidUntil).toBe(at(2 * GUILD_UPKEEP_MS).toISOString());
	});

	test("land nobody paid for is free to buy, with nothing on it", async () => {
		const old = await growing(500);
		const late = at(GUILD_UPKEEP_MS);
		expect((await myGuildLand(old.owner.userId, late)).plot).toBeNull();
		expect((await guildLandMap(late)).plots[old.number - 1]?.guild).toBeNull();
		await expect(
			waterGuildCrop(old.owner.id, 1, opts(late))
		).rejects.toMatchObject({ code: "NO_GUILD_LAND" });
		const next = await crew();
		const bought = await buyGuildPlot(next.owner.id, old.number, opts(late));
		expect(bought.state.plot).toMatchObject({ crop: null, harvests: 0 });
		expect(await notesOf(old.officer, "guild.land_lost")).toBe(1);
		expect(await notesOf(old.member, "guild.land_lost")).toBe(0);
		expect(
			await FarmGuildShareModel.exists({ guildId: old.guild._id })
		).toBeNull();
	});

	test("the job reminds the officers once, then clears the land", async () => {
		const { guild, officer, owner } = await settled();
		const due = at(GUILD_UPKEEP_MS - DAY_MS);
		await runGuildLandUpkeep(due);
		await runGuildLandUpkeep(due);
		expect(await notesOf(officer, "guild.land_due")).toBe(1);
		expect(await notesOf(owner, "guild.land_due")).toBe(1);
		await runGuildLandUpkeep(at(GUILD_UPKEEP_MS));
		expect(await notesOf(owner, "guild.land_lost")).toBe(1);
		expect(await FarmGuildPlotModel.exists({ guildId: guild._id })).toBeNull();
	});
});

describe("the crop", () => {
	test("members water it from their own tank, never past ripe", async () => {
		const { member, officer } = await growing(40);
		const last = await pour(member, 100);
		expect(last).toMatchObject({ poured: 40, ripe: true });
		expect(last.state.drips).toBe(60);
		expect((await plotOf(member.userId))?.drips).toBe(60);
		expect(last.state.plot).toMatchObject({ harvests: 1 });
		expect(last.state.plot?.shares.map((share) => share.drips)).toEqual([
			CORN.water - 40,
			40,
		]);
		expect(await notesOf(officer, "guild.land_ripe")).toBe(1);
		expect(await notesOf(member, "guild.land_ripe")).toBe(0);
		await expect(pour(member, 10)).rejects.toMatchObject({ code: "CROP_RIPE" });
	});

	test("the next one waits until this one is ripe", async () => {
		const { member, officer } = await growing(5);
		await expect(
			plantGuildCrop(officer.id, "wheat", opts(T0))
		).rejects.toMatchObject({ code: "GUILD_CROP_GROWING" });
		await pour(member, 5);
		const next = await plantGuildCrop(officer.id, "wheat", opts(T0));
		expect(next.state.plot?.crop).toMatchObject({ id: "wheat", water: 0 });
		expect(next.state.plot?.shares).toEqual([]);
	});

	test("members who water at once lose no drip", async () => {
		const { member, officer, owner, poured } = await growing(400);
		const team = [member, officer, owner];
		await Promise.all(team.map((p) => stock(p.userId, { drips: 50 })));
		const { ok } = await race(3, (i) =>
			waterGuildCrop(team[i]?.id ?? "", 10, opts(T0))
		);
		const sum = ok.reduce((total, one) => total + one.poured, 0);
		const { plot } = await myGuildLand(owner.userId, T0);
		expect(plot?.crop?.water).toBe(poured + sum);
		expect(plot?.shares.reduce((total, share) => total + share.drips, 0)).toBe(
			poured + sum
		);
	});
});

describe("the shares", () => {
	test("pay each member for their own drips, once", async () => {
		const { member } = await growing(400);
		await expect(collectGuildShares(member.id, opts(T0))).rejects.toMatchObject(
			{ code: "NOTHING_TO_COLLECT" }
		);
		await pour(member, 400);
		const before = await creditsOf(member.userId);
		const pay = guildCropPay("corn", 400);
		const { failed, ok } = await race(3, () =>
			collectGuildShares(member.id, opts(T0))
		);
		expect(ok).toHaveLength(1);
		expect(failed).toHaveLength(2);
		expect(ok[0]?.creditsCents).toBe(pay.cents);
		expect(ok[0]?.state.waiting).toEqual({ cents: 0, payCents: 0, xp: 0 });
		expect(await creditsOf(member.userId)).toBe(before + pay.cents);
		expect(await ledger(member.userId, "farm.guild_harvest")).not.toHaveLength(
			0
		);
	});

	test("the week's limit holds back credits, and they wait", async () => {
		const { member } = await growing(400);
		await pour(member, 400);
		const pay = guildCropPay("corn", 400);
		await FarmWeekModel.create({
			paidCents: FARM_RULES.weeklyCapCents - 100,
			userId: member.userId,
			week: "2026-11-30",
		});
		const now = await collectGuildShares(member.id, opts(T0));
		expect(now.creditsCents).toBe(100);
		expect(now.state.waiting).toEqual({
			cents: pay.cents - 100,
			payCents: 0,
			xp: 0,
		});
		await expect(collectGuildShares(member.id, opts(T0))).rejects.toMatchObject(
			{ code: "NOTHING_TO_COLLECT" }
		);
		const later = await collectGuildShares(member.id, opts(at(7 * DAY_MS)));
		expect(later.creditsCents).toBe(pay.cents - 100);
		expect(later.xp).toBe(0);
	});

	test("a share the limit holds back does not stop the others", async () => {
		const { guild, member } = await crew();
		const ripe = (ripeAt: Date) =>
			FarmGuildShareModel.create({
				cropId: "corn",
				drips: 400,
				guildId: guild._id,
				ripeAt,
				runId: new mongoose.Types.ObjectId(),
				userId: member.userId,
			});
		const paidIn = (week: string, paidCents: number) =>
			FarmWeekModel.create({ paidCents, userId: member.userId, week });
		const { cents } = guildCropPay("corn", 400);
		await paidIn("2026-11-30", FARM_RULES.weeklyCapCents);
		await ripe(T0);
		await ripe(at(1000));
		const first = await collectGuildShares(member.id, opts(at(2000)));
		expect(first.creditsCents).toBe(0);
		expect(first.xp).toBeGreaterThan(0);

		// Two shares wait for credits; a new one still pays its XP.
		await ripe(at(3000));
		const second = await collectGuildShares(member.id, opts(at(4000)));
		expect(second.xp).toBeGreaterThan(0);
		expect(second.state.waiting).toMatchObject({ cents: 3 * cents, xp: 0 });

		// A week with room for a part of the first one only.
		await paidIn("2026-12-07", FARM_RULES.weeklyCapCents - 100);
		const later = await collectGuildShares(member.id, opts(at(7 * DAY_MS)));
		expect(later.creditsCents).toBe(100);
		expect(later.state.waiting.cents).toBe(3 * cents - 100);
	});

	test("stay with a player who left and with land that is gone", async () => {
		const { guild, member } = await growing(400);
		await pour(member, 400);
		await GuildMemberModel.deleteOne({ userId: member.userId });
		await withTransaction((session) =>
			dropGuildPlots({ guildId: guild._id }, session)
		);
		const mine = await myGuildLand(member.userId, T0);
		expect(mine).toMatchObject({ guild: null, manages: false, plot: null });
		const paid = await collectGuildShares(member.id, opts(T0));
		expect(paid.creditsCents).toBe(guildCropPay("corn", 400).cents);
	});
});

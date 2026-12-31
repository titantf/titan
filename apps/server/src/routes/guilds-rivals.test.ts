// Guild rivals and trophies (services/guilds/rivals.ts): once last week is
// final the job pairs this week's rivals, once a rival week is final it
// settles both scores and the Rival Cup, and trophies come from what is
// stored. Members read this week's rival and the shelf (GET
// /:tag/rival-trophies); last week's results carry the rivalry and that
// week's trophies. Weeks far in the past keep each test's Mondays its own.
import { describe, expect, test } from "bun:test";

import {
	call,
	crew,
	db,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const { pickedGoal } = await import("@hype/contracts/guild-picks-rules");
const { countedPart } = await import("@hype/contracts/guilds-rules");
const { WEEK_MS, weekNumber, weekStart } = await import(
	"@hype/contracts/guilds-week"
);
const {
	guildRivalResult,
	guildRivalTrophies,
	guildTrophies,
	matchGuildRivals,
	runGuildRivals,
	settleGuildRivals,
} = await import("../services/guilds/rivals");

const {
	ContractModel,
	ContractRunModel,
	ContractTaskModel,
	GuildContractWeekModel,
	GuildMemberModel,
	GuildModel,
	GuildRivalModel,
	GuildWeekScoreModel,
} = db;

registerGuildTestDb();

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const THIS_MONDAY = weekStart(Date.now());

type Crew = Awaited<ReturnType<typeof crew>>;

/** A stored week score; placed unless `placed` is false. */
const scoreRow = (
	who: Crew,
	startMs: number,
	score: number,
	{ of = 1, place = 1, placed = true } = {}
) => {
	const members =
		score > 0
			? [
					{ points: Math.ceil(score / 2), userId: who.owner.id },
					{ points: Math.floor(score / 2), userId: who.member.id },
				]
			: [];
	return GuildWeekScoreModel.create({
		counted: members.length,
		guildId: who.guild.id,
		members,
		score,
		weekStart: new Date(startMs),
		...(placed
			? { of, place: score > 0 ? place : null, placedAt: new Date(startMs) }
			: {}),
	});
};

/** One side of a rival pair, as the job writes it. */
const side = (us: Crew, them: Crew, startMs: number, extra = {}) =>
	GuildRivalModel.create({
		guildId: us.guild.id,
		ourActive: 2,
		ourAverage: 100,
		rival: {
			color: "#3b82f6",
			emblem: "shield",
			name: `Squad ${them.guild.tag}`,
			tag: them.guild.tag,
		},
		rivalId: them.guild.id,
		theirActive: 2,
		theirAverage: 100,
		weekStart: new Date(startMs),
		...extra,
	});

const oid = (who: Crew) => new db.mongoose.Types.ObjectId(who.guild.id);

let seq = 0;
/** A staff contract with one task. */
async function staffContract(): Promise<string> {
	seq += 1;
	const name = `Rival job ${seq}`;
	const c = await ContractModel.create({ enabled: true, name });
	await ContractTaskModel.create({
		contractId: c._id,
		description: "Kills",
		goal: 10,
	});
	return String(c._id);
}

const run = (user: TestUser, contractId: string, acceptedAt: number) =>
	ContractRunModel.create({
		acceptedAt: new Date(acceptedAt),
		contractId,
		status: "rewarded",
		steamId: user.steamId,
		userId: user.id,
	});

const rivalOf = async (who: Crew, startMs: number) =>
	await GuildRivalModel.findOne({
		guildId: who.guild.id,
		weekStart: new Date(startMs),
	}).lean();

describe("pairing", () => {
	test("waits for last week to be final, then pairs every guild, once", async () => {
		const last = THIS_MONDAY - 60 * WEEK_MS;
		const now = last + WEEK_MS + HOUR;
		const [a, b, c, d] = await Promise.all([crew(), crew(), crew(), crew()]);
		await scoreRow(a, last, 1000, { of: 3, placed: false });
		await scoreRow(b, last, 900, { of: 3, place: 2 });
		// Far below the others: paired anyway, with the nearest guild.
		await scoreRow(c, last, 300, { of: 3, place: 3 });
		// Nobody scored (#1207: such guilds used to get no rival).
		await scoreRow(d, last, 0, { of: 3 });

		expect(await matchGuildRivals(now)).toBe(0);
		await GuildWeekScoreModel.updateOne(
			{ guildId: a.guild.id, weekStart: new Date(last) },
			{ $set: { of: 3, place: 1, placedAt: new Date(now) } }
		);
		expect(await matchGuildRivals(now)).toBe(4);
		expect(await matchGuildRivals(now)).toBe(0);

		const start = last + WEEK_MS;
		const [ra, rb, rc, rd] = await Promise.all(
			[a, b, c, d].map((x) => rivalOf(x, start))
		);
		expect(ra).toMatchObject({
			ourActive: 2,
			ourAverage: 1000,
			theirActive: 2,
			theirAverage: 900,
		});
		expect(String(ra?.rivalId)).toBe(b.guild.id);
		expect(ra?.rival.tag).toBe(b.guild.tag);
		expect(String(rb?.rivalId)).toBe(a.guild.id);
		expect(String(rc?.rivalId)).toBe(d.guild.id);
		expect(rd).toMatchObject({
			ourActive: 0,
			ourAverage: 0,
			theirAverage: 300,
		});
	});

	test("never pairs last week's rivals again, and leaves out disbanded guilds", async () => {
		await GuildModel.deleteMany({});
		const last = THIS_MONDAY - 70 * WEEK_MS;
		const [e, f, g, gone] = await Promise.all([crew(), crew(), crew(), crew()]);
		// E and F were rivals last week.
		await Promise.all([
			side(e, f, last),
			side(f, e, last),
			scoreRow(e, last, 1000),
			scoreRow(f, last, 1000),
			scoreRow(g, last, 900),
			scoreRow(gone, last, 950),
		]);
		await GuildModel.deleteOne({ _id: gone.guild.id });

		const ran = await runGuildRivals(last + WEEK_MS + HOUR);
		// Three guilds: one pair and the odd one facing G one way.
		expect(ran).toEqual({ matched: 3, settled: 2 });
		const start = last + WEEK_MS;
		const rows = await GuildRivalModel.find({ weekStart: new Date(start) });
		const paired = rows.map((r) => String(r.guildId));
		expect(paired.sort()).toEqual([e.guild.id, f.guild.id, g.guild.id].sort());
		expect(rows.map((r) => String(r.rivalId))).not.toContain(gone.guild.id);
		// E and F never face each other again: both face G.
		const others = rows.filter((r) => String(r.guildId) !== g.guild.id);
		expect(others.map((r) => String(r.rivalId))).toEqual([
			g.guild.id,
			g.guild.id,
		]);
	});

	test("a stuck week waits at most six hours; a guild made mid-week gets a rival", async () => {
		await GuildModel.deleteMany({});
		const last = THIS_MONDAY - 85 * WEEK_MS;
		const start = last + WEEK_MS;
		const [h, i] = await Promise.all([crew(), crew()]);
		// Last week never placed (a stuck close): nothing at 05:00 ...
		await scoreRow(h, last, 50, { placed: false });
		expect(await matchGuildRivals(start + 5 * HOUR)).toBe(0);
		// ... and every guild is paired from 06:00.
		expect(await matchGuildRivals(start + 6 * HOUR)).toBe(2);
		expect(String((await rivalOf(h, start))?.rivalId)).toBe(i.guild.id);

		const late = await crew();
		expect(await matchGuildRivals(start + 3 * DAY)).toBe(1);
		const row = await rivalOf(late, start);
		expect([h.guild.id, i.guild.id]).toContain(String(row?.rivalId));
		// The one-way side: H and I keep each other.
		expect(String((await rivalOf(i, start))?.rivalId)).toBe(h.guild.id);
		// Unsettled rows of this week would be settled by the next suite.
		await GuildRivalModel.deleteMany({ weekStart: new Date(start) });
	});
});

describe("settling", () => {
	test("writes both scores once the week is final; a draw wins no cup", async () => {
		const week = THIS_MONDAY - 80 * WEEK_MS;
		const now = week + WEEK_MS + HOUR;
		const [h, i, j, k] = await Promise.all([crew(), crew(), crew(), crew()]);
		await Promise.all([
			side(h, i, week),
			side(i, h, week),
			side(j, k, week),
			side(k, j, week),
		]);
		await scoreRow(h, week, 500, { of: 4 });
		await scoreRow(i, week, 400, { of: 4, placed: false });
		await scoreRow(j, week, 300, { of: 4, place: 3 });
		await scoreRow(k, week, 300, { of: 4, place: 3 });

		expect(await settleGuildRivals(now)).toBe(0);
		// Before it settles, last week's results count from the score rows.
		expect(await guildRivalResult(oid(h), week)).toMatchObject({
			ourScore: 500,
			theirScore: 400,
		});
		await GuildWeekScoreModel.updateOne(
			{ guildId: i.guild.id, weekStart: new Date(week) },
			{ $set: { of: 4, place: 2, placedAt: new Date(now) } }
		);
		expect(await settleGuildRivals(now)).toBe(4);
		expect(await settleGuildRivals(now)).toBe(0);

		const [rh, ri, rj, rk] = await Promise.all(
			[h, i, j, k].map((x) => rivalOf(x, week))
		);
		expect(rh).toMatchObject({ ourScore: 500, theirScore: 400, won: true });
		expect(ri).toMatchObject({ ourScore: 400, theirScore: 500, won: false });
		expect(rj?.won).toBe(false);
		expect(rk?.won).toBe(false);
		expect(rh?.settledAt).toBeInstanceOf(Date);

		const result = await guildRivalResult(oid(h), week);
		expect(result).toMatchObject({ ourScore: 500, theirScore: 400 });
		expect(result?.guild.tag).toBe(i.guild.tag);
	});
});

describe("trophies", () => {
	test("a top three week, a picked contract at gold and a won rivalry, newest first", async () => {
		const older = THIS_MONDAY - 90 * WEEK_MS;
		const week = older + WEEK_MS;
		const [m, n] = await Promise.all([crew(), crew()]);
		await scoreRow(m, older, 200, { of: 5, place: 4 });
		await scoreRow(m, week, 800, { of: 5, place: 2 });
		await side(m, n, week, {
			ourScore: 800,
			settledAt: new Date(week + WEEK_MS),
			theirScore: 100,
			won: true,
		});
		const contract = await ContractModel.create({ name: "Gold job" });
		const contractId = String(contract._id);
		const bar = {
			cap: 20,
			completed: true,
			contributors: 2,
			goal: 100,
			minimum: 5,
			progress: 100,
			qualified: 2,
		};
		await GuildContractWeekModel.create({
			closedAt: new Date(week + WEEK_MS),
			guildId: m.guild.id,
			members: 3,
			picks: [
				{
					contractId,
					name: "Gold job",
					pickedAt: new Date(week + HOUR),
					pickedById: m.owner.id,
				},
			],
			results: [{ ...bar, contractId, medal: "gold" }],
			weekStart: new Date(week),
		});

		const all = await guildTrophies(oid(m));
		expect(all.map((t) => t.kind)).toEqual([
			"week-2",
			"rival-cup",
			"gold-contract",
		]);
		const weekIso = new Date(week).toISOString();
		expect(all[0]).toMatchObject({ of: 5, weekStart: weekIso });
		expect(all[1]?.rivalTag).toBe(n.guild.tag);
		expect(all[2]?.contract).toBe("Gold job");
		expect(await guildTrophies(oid(m), older)).toEqual([]);
		expect(await guildTrophies(oid(n))).toEqual([]);
	});
});

describe("the members' read", () => {
	test("this week's rival with both running scores; members only", async () => {
		const start = THIS_MONDAY - 100 * WEEK_MS;
		const now = start + 3 * DAY;
		const [p, q] = await Promise.all([crew(), crew()]);
		await side(p, q, start, { ourAverage: 300, theirAverage: 280 });
		await side(q, p, start);
		const id = await staffContract();
		await GuildMemberModel.updateMany(
			{ guildId: p.guild.id },
			{ $set: { joinedAt: new Date(start - 3 * DAY) } }
		);
		await GuildContractWeekModel.create({
			closedAt: null,
			guildId: p.guild.id,
			members: 3,
			picks: [
				{
					contractId: id,
					name: "Job",
					pickedAt: new Date(start + HOUR),
					pickedById: p.owner.id,
				},
			],
			results: [],
			weekStart: new Date(start),
		});
		await run(p.member, id, start + 2 * HOUR);

		const read = await guildRivalTrophies(p.guild.tag, p.member, now);
		expect(read.matched).toBe(true);
		expect(read.rival).toMatchObject({
			matchedOn: { ourAverage: 300, theirAverage: 280 },
			memberCount: 3,
			ourScore: countedPart(100, pickedGoal(3)),
			theirScore: 0,
		});
		expect(read.rival?.guild.tag).toBe(q.guild.tag);
		expect(read.week).toEqual({
			endsAt: new Date(start + WEEK_MS).toISOString(),
			number: weekNumber(start),
			startsAt: new Date(start).toISOString(),
		});

		const res = await call("GET", `/${p.guild.tag}/rival-trophies`, p.member);
		expect(res.status).toBe(200);
		const body = (await res.json()) as { rival: unknown; trophies: unknown[] };
		expect(body.rival).toBeNull();
		expect(body.trophies).toEqual([]);
		const outsider = await makeUser();
		expect(
			(await call("GET", `/${p.guild.tag}/rival-trophies`, outsider)).status
		).toBe(403);
	});

	test("last week's results carry the rivalry and the trophies it won", async () => {
		const last = THIS_MONDAY - WEEK_MS;
		const [r, s] = await Promise.all([crew(), crew()]);
		await scoreRow(r, last, 600, { of: 2 });
		await side(r, s, last, {
			ourScore: 600,
			settledAt: new Date(THIS_MONDAY),
			theirScore: 200,
			won: true,
		});
		const path = (x: Crew) => `/${x.guild.tag}/contracts/last-week`;
		const res = await call("GET", path(r), r.member);
		expect(res.status).toBe(200);
		const body = (await res.json()) as {
			rival: { guild: { tag: string }; ourScore: number; theirScore: number };
			trophies: { kind: string }[];
		};
		expect(body.rival).toMatchObject({ ourScore: 600, theirScore: 200 });
		expect(body.rival.guild.tag).toBe(s.guild.tag);
		expect(body.trophies.map((t) => t.kind)).toEqual(["week-1", "rival-cup"]);

		const other = await call("GET", path(s), s.member);
		const theirs = (await other.json()) as { trophies: unknown[] };
		expect(theirs.trophies).toEqual([]);
	});
});

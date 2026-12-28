// The hand-out of the Rival Cups with the clock moved over a real week's end:
// the ISO week 52 of Monday 21 December 2026, whose first cups are given at
// 00:00 UTC on Monday 28 December (#701). Everything goes the way it does on
// the site: the job pairs, closes, places and settles, officers pick over
// HTTP, and the members read the results page and the trophy shelf.
import {
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setSystemTime,
	test,
} from "bun:test";
import type { GuildContractLastWeek } from "@hype/contracts/guild-contracts";
import type { GuildRivalTrophies } from "@hype/contracts/guild-rivals";

import { warnedBy } from "../testing/warned";
import {
	call,
	crew,
	db,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const { guildsJobs } = await import("../jobs/pkg-guilds");
const { runJob } = await import("../jobs/runner");
const { bareContext } = await import("../jobs/test-helpers");

const {
	ContractModel,
	ContractRunModel,
	ContractTaskModel,
	GuildContractWeekModel,
	GuildMemberModel,
	GuildModel,
	GuildRivalModel,
	GuildWeekScoreModel,
	JobRunModel,
	SessionModel,
} = db;

registerGuildTestDb();

const SECOND = 1000;
const SLOT = 600 * SECOND;
const HOUR = 3600 * SECOND;
const DAY = 24 * HOUR;
/** The members join on Friday, so their wait is over when the week starts. */
const FRIDAY = Date.UTC(2026, 11, 18, 12);
const MONDAY = Date.UTC(2026, 11, 21);
const CLOSE = Date.UTC(2026, 11, 28);
/** The first job after the end: a week stays open for a minute (#3679). */
const FIRST_RUN = CLOSE + 67 * SECOND;
const NOTHING = {
	closed: 0,
	failed: 0,
	matched: 0,
	placed: 0,
	scored: 0,
	settled: 0,
};

type Crew = Awaited<ReturnType<typeof crew>>;

const cupJob = () => {
	const job = guildsJobs.find((j) => j.name === "guild-contract-weeks");
	if (!job) {
		throw new Error("the guild-contract-weeks job is gone");
	}
	return job;
};

/** The job as the scheduler starts it at `at`; returns what it counted. */
async function tick(at: number) {
	setSystemTime(new Date(at));
	const slot = new Date(Math.floor(at / SLOT) * SLOT);
	const ran = await runJob(cupJob(), "cron", { slot });
	if (!(ran.ran && ran.status === "ok")) {
		throw new Error(`the job did not run: ${JSON.stringify(ran)}`);
	}
	return ran.result;
}

/** Guilds made on Friday; the first and the second become rivals, and so on. */
async function guilds(count: number): Promise<Crew[]> {
	setSystemTime(new Date(FRIDAY));
	const made: Crew[] = [];
	for (let i = 0; i < count; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: the order they are made in decides who meets whom
		made.push(await crew());
	}
	// The sign-ins outlast the moved clock and the database's own clean-up.
	await SessionModel.updateMany(
		{},
		{ $set: { expiresAt: new Date(Date.UTC(2100, 0)) } }
	);
	return made;
}

/** A staff contract with one task. */
async function staffContract(): Promise<string> {
	const c = await ContractModel.create({ enabled: true, name: "Cup job" });
	await ContractTaskModel.create({
		contractId: c._id,
		description: "Kills",
		goal: 10,
	});
	return String(c._id);
}

const rivalRow = async (who: Crew, startMs = MONDAY) =>
	await GuildRivalModel.findOne({
		guildId: who.guild.id,
		weekStart: new Date(startMs),
	}).lean();

const finish = (user: TestUser, contractId: string, at: number) =>
	ContractRunModel.create({
		acceptedAt: new Date(at),
		contractId,
		status: "rewarded",
		steamId: user.steamId,
		userId: user.id,
	});

/**
 * The week up to Sunday night: paired on Monday, each guild picks the same
 * contract, and `finishers[i]` members of guild i finish it (100 points each).
 */
async function playedWeek(finishers: number[]) {
	const made = await guilds(finishers.length);
	expect(await tick(MONDAY + 7 * SECOND)).toEqual({
		...NOTHING,
		matched: made.length,
	});
	const contractId = await staffContract();
	setSystemTime(new Date(MONDAY + 10 * HOUR));
	for (const [i, who] of made.entries()) {
		// Neighbours are rivals: 0 and 1, 2 and 3.
		const rival = made[i % 2 === 0 ? i + 1 : i - 1];
		// biome-ignore lint/performance/noAwaitInLoops: one guild after another
		const row = await rivalRow(who);
		expect(String(row?.rivalId)).toBe(String(rival?.guild.id));
		const picked = await call(
			"POST",
			`/${who.guild.tag}/contracts`,
			who.officer,
			{ body: { contractId } }
		);
		expect(picked.status).toBe(200);
		const players = [who.member, who.officer, who.owner];
		for (const user of players.slice(0, finishers[i])) {
			// biome-ignore lint/performance/noAwaitInLoops: seed rows
			await finish(user, contractId, MONDAY + 2 * DAY);
		}
	}
	return { contractId, made: made as [Crew, Crew, ...Crew[]] };
}

async function read<T>(who: Crew, page: string): Promise<T> {
	const res = await call("GET", `/${who.guild.tag}/${page}`, who.member);
	expect(res.status).toBe(200);
	return (await res.json()) as T;
}

const lastWeek = (who: Crew) =>
	read<GuildContractLastWeek>(who, "contracts/last-week");
const shelf = (who: Crew) => read<GuildRivalTrophies>(who, "rival-trophies");

const cupsOn = async (who: Crew) =>
	(await shelf(who)).trophies.filter((t) => t.kind === "rival-cup");

/** Guild ids of every cup ever stored. */
const cupHolders = async () =>
	(await GuildRivalModel.find({ won: true }).lean()).map((r) =>
		String(r.guildId)
	);

beforeAll(async () => {
	// The unique indexes are what keeps two runs at once from doubling a row.
	await Promise.all(
		[GuildRivalModel, GuildWeekScoreModel, JobRunModel].map((m) => m.init())
	);
}, 60_000);

beforeEach(async () => {
	await Promise.all(
		[
			ContractModel,
			ContractRunModel,
			ContractTaskModel,
			GuildContractWeekModel,
			GuildMemberModel,
			GuildModel,
			GuildRivalModel,
			GuildWeekScoreModel,
			JobRunModel,
		].map((m) => m.collection.deleteMany({}))
	);
});

afterEach(() => {
	setSystemTime();
});

describe("the week of 21 to 27 December 2026", () => {
	test("gives one cup a minute after midnight, and both pages show it", async () => {
		const { contractId, made } = await playedWeek([3, 1]);
		const [winner, loser] = made;
		// The last second of Sunday counts, the first of Monday does not: with
		// it this would be a draw and nobody's cup.
		await finish(loser.officer, contractId, CLOSE - SECOND);
		await finish(loser.owner, contractId, CLOSE);

		expect(await tick(CLOSE - SECOND)).toEqual(NOTHING);
		expect(await cupHolders()).toEqual([]);
		expect(await tick(FIRST_RUN)).toEqual({
			...NOTHING,
			closed: 2,
			matched: 2,
			placed: 2,
			settled: 2,
		});
		expect(await cupHolders()).toEqual([winner.guild.id]);

		const won = await lastWeek(winner);
		expect(won.weekStart).toBe("2026-12-21T00:00:00.000Z");
		expect(won.weekEnd).toBe("2026-12-28T00:00:00.000Z");
		expect(won.rival).toMatchObject({ ourScore: 300, theirScore: 200 });
		expect(won.rival?.guild.tag).toBe(loser.guild.tag);
		expect(won.trophies.map((t) => t.kind)).toEqual(["week-1", "rival-cup"]);
		const lost = await lastWeek(loser);
		expect(lost.rival).toMatchObject({ ourScore: 200, theirScore: 300 });
		expect(lost.trophies.map((t) => t.kind)).toEqual(["week-2"]);

		const cups = await cupsOn(winner);
		expect(cups).toHaveLength(1);
		expect(cups[0]).toMatchObject({
			rivalTag: loser.guild.tag,
			weekStart: "2026-12-21T00:00:00.000Z",
			wonAt: "2026-12-28T00:00:00.000Z",
		});
		expect(await cupsOn(loser)).toEqual([]);
		const next = await shelf(winner);
		expect(next.week.number).toBe(53);
		expect(next.rival).toMatchObject({ ourScore: 0, theirScore: 0 });
	});

	test("gives it once when the job runs twice, also at the same moment", async () => {
		const { made } = await playedWeek([2, 1]);
		const [winner] = made;
		const job = cupJob();
		// One of them may give up on a row another has just written: what is
		// stored in the end counts.
		await Promise.allSettled([
			tick(FIRST_RUN),
			// Two more without the lock, as from a server whose lock ran out.
			job.run(bareContext(job)),
			job.run(bareContext(job)),
		]);
		const first = await rivalRow(winner);
		expect(first).toMatchObject({ ourScore: 200, theirScore: 100, won: true });
		expect(await tick(CLOSE + SLOT)).toEqual(NOTHING);
		expect((await rivalRow(winner))?.settledAt).toEqual(
			first?.settledAt as Date
		);
		expect(await cupHolders()).toEqual([winner.guild.id]);
		expect(await cupsOn(winner)).toHaveLength(1);
		expect(await GuildRivalModel.countDocuments({})).toBe(4);
	});

	test.each([
		["a day", DAY],
		["a week", 8 * DAY],
	])("still gives it when the first run is %s late", async (_name, late) => {
		const { made } = await playedWeek([2, 1]);
		const [winner, loser] = made;
		expect(await tick(CLOSE + late)).toMatchObject({ closed: 2, settled: 2 });
		expect(await cupHolders()).toEqual([winner.guild.id]);
		expect((await cupsOn(winner)).map((t) => t.weekStart)).toEqual([
			"2026-12-21T00:00:00.000Z",
		]);
		expect(await cupsOn(loser)).toEqual([]);
	});

	test("goes on where a restart cut the run off", async () => {
		const { made } = await playedWeek([2, 1]);
		setSystemTime(new Date(FIRST_RUN));
		// The server stops after the first guild's week.
		let looks = 0;
		const signal = {
			get aborted() {
				looks += 1;
				return looks > 1;
			},
		} as AbortSignal;
		const job = cupJob();
		expect(await job.run({ ...bareContext(job), signal })).toEqual({
			...NOTHING,
			closed: 1,
		});
		expect(await cupHolders()).toEqual([]);
		expect(await tick(CLOSE + SLOT)).toEqual({
			...NOTHING,
			closed: 1,
			matched: 2,
			placed: 2,
			settled: 2,
		});
		expect(await cupHolders()).toEqual([made[0].guild.id]);
	});

	test("a results page opened before the job shows the rival's real score", async () => {
		const { made } = await playedWeek([2, 1]);
		const [winner, loser] = made;
		setSystemTime(new Date(CLOSE + 61 * SECOND));
		const early = await lastWeek(loser);
		expect(early.rival).toMatchObject({ ourScore: 100, theirScore: 200 });
		expect(early.trophies.map((t) => t.kind)).not.toContain("rival-cup");
		expect(await tick(FIRST_RUN)).toMatchObject({
			closed: 0,
			settled: 2,
		});
		expect(await cupHolders()).toEqual([winner.guild.id]);
	});
});

describe("a week that does not go as planned", () => {
	test("one guild that cannot be closed holds up only its own rivalry", async () => {
		const { made } = await playedWeek([2, 1, 1, 2]);
		const [first, , third, stuck] = made as [Crew, Crew, Crew, Crew];
		const week = { guildId: new db.mongoose.Types.ObjectId(stuck.guild.id) };
		const weeks = GuildContractWeekModel.collection;
		await weeks.updateOne(week, { $unset: { "picks.0.pickedAt": "" } });

		const { events, result } = await warnedBy("guilds.week_close_failed", () =>
			tick(FIRST_RUN)
		);
		expect(result).toEqual({ ...NOTHING, closed: 3, failed: 1 });
		expect(events.map((e) => e.guildId)).toEqual([stuck.guild.id]);
		// Its rival can still open the results.
		expect((await lastWeek(third)).scores.week?.score).toBe(100);

		// Six hours on, the others stop waiting for it.
		expect(await tick(CLOSE + 6 * HOUR)).toEqual({
			...NOTHING,
			failed: 1,
			matched: 4,
			settled: 2,
		});
		expect(await cupHolders()).toEqual([first.guild.id]);
		expect((await rivalRow(third))?.settledAt).toBeUndefined();

		// Put right, it closes and gets the cup it won.
		await weeks.updateOne(week, {
			$set: { "picks.0.pickedAt": new Date(MONDAY + 10 * HOUR) },
		});
		expect(await tick(CLOSE + 7 * HOUR)).toEqual({
			...NOTHING,
			closed: 1,
			placed: 4,
			settled: 2,
		});
		expect((await cupHolders()).sort()).toEqual(
			[first.guild.id, stuck.guild.id].sort()
		);
	});

	test("a rival disbanded mid-week: the other guild wins, nothing fails", async () => {
		const { made } = await playedWeek([1, 2]);
		const [left, gone] = made;
		setSystemTime(new Date(MONDAY + 3 * DAY));
		const disband = await call("DELETE", `/${gone.guild.tag}`, gone.owner);
		expect(disband.status).toBe(200);
		expect((await shelf(left)).rival).toMatchObject({
			guild: { tag: gone.guild.tag },
			ourScore: 100,
			theirScore: 0,
		});

		expect(await tick(FIRST_RUN)).toEqual({
			...NOTHING,
			closed: 1,
			placed: 1,
			settled: 2,
		});
		expect(await cupHolders()).toEqual([left.guild.id]);
		const results = await lastWeek(left);
		expect(results.rival?.guild.tag).toBe(gone.guild.tag);
		expect(results.rival).toMatchObject({ ourScore: 100, theirScore: 0 });
		// Nobody is left to face: no rival, and the page says so.
		expect(await shelf(left)).toMatchObject({ matched: true, rival: null });
	});

	test("a draw gives no cup, and a renamed rival shows its new tag", async () => {
		const { made } = await playedWeek([1, 1]);
		const [us, them] = made;
		await GuildModel.updateOne(
			{ _id: them.guild.id },
			{ $set: { name: "New name", tag: "NEWT" } }
		);
		expect(await tick(FIRST_RUN)).toMatchObject({ settled: 2 });
		expect(await cupHolders()).toEqual([]);
		expect((await lastWeek(us)).rival).toMatchObject({
			guild: { name: "New name", tag: "NEWT" },
			ourScore: 100,
			theirScore: 100,
		});
	});
});

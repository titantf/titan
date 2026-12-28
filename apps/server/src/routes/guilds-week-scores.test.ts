// Guild weekly scores (services/guilds/week-scores.ts): closing a week stores
// the guild's score, members and best member once; the job scores weeks
// closed before that existed and places every guild of a week once all are
// in; last week's results (GET /:tag/contracts/last-week) read them.
import { describe, expect, test } from "bun:test";

import {
	call,
	crew,
	db,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const { pickedGoal } = await import("@hype/contracts/guild-picks-rules");
const { countedPart } = await import("@hype/contracts/guilds-rules");
const { WEEK_MS, weekStart } = await import("@hype/contracts/guilds-week");
const {
	closeEndedGuildContractWeeks,
	GUILD_WEEK_GRACE_MS,
	guildContractLastWeek,
} = await import("../services/guilds/contract-weeks");
const {
	memberPointsOf,
	placesOf,
	readGuildWeekScore,
	recordGuildWeekScore,
	scoreGuildWeeks,
} = await import("../services/guilds/week-scores");

const {
	ContractModel,
	ContractRunModel,
	ContractTaskModel,
	GuildContractWeekModel,
	GuildMemberModel,
	GuildWeekScoreModel,
	mongoose,
} = db;

registerGuildTestDb();

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let seq = 0;
/** A staff contract with one task. */
async function staffContract(): Promise<string> {
	seq += 1;
	const c = await ContractModel.create({
		enabled: true,
		name: `Week job ${seq}`,
	});
	await ContractTaskModel.create({
		contractId: c._id,
		description: "Kills",
		goal: 10,
	});
	return String(c._id);
}

/** A week row with one pick an hour after Monday, open or closed. */
const pickedWeek = (
	guildId: string,
	startMs: number,
	contractId: string,
	pickedById: string,
	closed: boolean
) =>
	GuildContractWeekModel.create({
		closedAt: closed ? new Date(startMs + WEEK_MS) : null,
		guildId,
		members: 3,
		picks: [
			{
				contractId,
				name: "Job",
				pickedAt: new Date(startMs + HOUR),
				pickedById,
			},
		],
		results: [],
		weekStart: new Date(startMs),
	});

const run = (
	user: TestUser,
	contractId: string,
	status: "active" | "rewarded",
	acceptedAt: number
) =>
	ContractRunModel.create({
		acceptedAt: new Date(acceptedAt),
		contractId,
		status,
		steamId: user.steamId,
		userId: user.id,
	});

/** Everyone in the guild joined long before `ms`, so their runs count. */
const joinedBefore = (guildId: string, ms: number) =>
	GuildMemberModel.updateMany(
		{ guildId },
		{ $set: { joinedAt: new Date(ms - 3 * DAY) } }
	);

describe("the maths", () => {
	test("places: ties share one, the next skips, no points no place", () => {
		expect(placesOf([300, 200, 200, 100, 0])).toEqual([1, 2, 2, 4, null]);
		expect(placesOf([])).toEqual([]);
	});

	test("a member's points: each pick capped at its share, then added up", () => {
		const a = new mongoose.Types.ObjectId();
		const b = new mongoose.Types.ObjectId();
		const [c1, c2, other] = [1, 2, 3].map(() => new mongoose.Types.ObjectId());
		const goal = pickedGoal(10);
		const week = {
			_id: new mongoose.Types.ObjectId(),
			guildId: new mongoose.Types.ObjectId(),
			members: 10,
			picks: [c1, c2].map((contractId) => ({
				contractId,
				pickedAt: new Date(),
				pickedById: a,
			})),
			results: [],
			weekStart: new Date(),
		};
		const raw = new Map([
			[
				String(c1),
				new Map([
					[String(a), 900],
					[String(b), 40],
				]),
			],
			[String(c2), new Map([[String(a), 50]])],
			// Not one of the week's picks: left out.
			[String(other), new Map([[String(b), 500]])],
		]);
		const points = memberPointsOf(week as never, raw);
		expect(points.map((p) => [String(p.userId), p.points])).toEqual([
			[String(a), countedPart(900, goal) + countedPart(50, goal)],
			[String(b), countedPart(40, goal)],
		]);
	});
});

describe("closing a week", () => {
	test("stores the score, the best member and every member's points once; the results read them", async () => {
		const { guild, member, officer, owner } = await crew();
		const id = await staffContract();
		const now = Date.now();
		const lastStart = weekStart(now) - WEEK_MS;
		await joinedBefore(guild.id, lastStart);
		await pickedWeek(guild.id, lastStart, id, officer.id, false);
		await run(member, id, "rewarded", lastStart + 2 * HOUR);
		const half = await run(officer, id, "active", lastStart + 3 * HOUR);
		await ContractTaskModel.create({
			contractId: id,
			description: "Kills",
			goal: 10,
			progress: 5,
			runId: half._id,
		});

		expect(
			(await closeEndedGuildContractWeeks(now)).closed
		).toBeGreaterThanOrEqual(1);
		const goal = pickedGoal(3);
		const memberPoints = countedPart(100, goal);
		const officerPoints = countedPart(50, goal);

		const row = await GuildWeekScoreModel.findOne({ guildId: guild.id }).lean();
		expect(row?.score).toBe(memberPoints + officerPoints);
		expect(row?.counted).toBe(2);
		expect(String(row?.best?.userId)).toBe(member.id);
		expect(row?.members.map((m) => String(m.userId))).toEqual([
			member.id,
			officer.id,
		]);

		const res = await call("GET", `/${guild.tag}/contracts/last-week`, officer);
		expect(res.status).toBe(200);
		const { scores } = (await res.json()) as {
			scores: {
				best: { player: { userId: string }; points: number } | null;
				previous: unknown;
				week: {
					counted: number;
					of: number;
					place: number | null;
					score: number;
				};
				you: { counted: boolean; place: number; points: number } | null;
			};
		};
		expect(scores.week.score).toBe(memberPoints + officerPoints);
		expect(scores.week.place).toBeGreaterThanOrEqual(1);
		expect(scores.week.of).toBeGreaterThanOrEqual(1);
		expect(scores.best?.player.userId).toBe(member.id);
		expect(scores.best?.points).toBe(memberPoints);
		expect(scores.you).toEqual({
			counted: true,
			place: 2,
			points: officerPoints,
		});
		expect(scores.previous).toBeNull();

		// Never rewritten: a second write with other points changes nothing.
		const week = await GuildContractWeekModel.findOne({
			guildId: guild.id,
		}).lean();
		await recordGuildWeekScore(week as never, new Map());
		expect(
			(await GuildWeekScoreModel.findOne({ guildId: guild.id }).lean())?.score
		).toBe(memberPoints + officerPoints);

		const ownerRes = await call(
			"GET",
			`/${guild.tag}/contracts/last-week`,
			owner
		);
		const ownerScores = (
			(await ownerRes.json()) as { scores: { you: unknown } }
		).scores;
		expect(ownerScores.you).toBeNull();
	});

	test("points sent just after the end still count: the week stays open for a minute", async () => {
		const { guild, member, officer } = await crew();
		const id = await staffContract();
		// Far in the past, so no other test's weeks share this Monday.
		const start = weekStart(Date.now()) - 80 * WEEK_MS;
		const end = start + WEEK_MS;
		await joinedBefore(guild.id, start);
		await pickedWeek(guild.id, start, id, officer.id, false);
		await run(member, id, "rewarded", start + 2 * HOUR);
		const closedAt = async () =>
			(await GuildContractWeekModel.findOne({ guildId: guild.id }).lean())
				?.closedAt ?? null;
		const part = countedPart(100, pickedGoal(3));

		const early = end + GUILD_WEEK_GRACE_MS - 1;
		await closeEndedGuildContractWeeks(early);
		const shown = await guildContractLastWeek(guild.tag, member.id, early);
		expect(shown.contracts[0]?.progress).toBe(part);
		expect(shown.scores.week).toBeNull();
		expect(shown.rival).toBeNull();
		expect(await closedAt()).toBeNull();

		// A server sends the last run of the week only now.
		await run(officer, id, "rewarded", end - HOUR);
		await closeEndedGuildContractWeeks(end + GUILD_WEEK_GRACE_MS);
		expect(await closedAt()).not.toBeNull();
		const read = await readGuildWeekScore(guild.id, start);
		expect(read?.score).toBe(2 * part);
	});

	test("who leaves or is removed after the week ended still counts for it, once", async () => {
		const { guild, member, officer, owner } = await crew();
		const id = await staffContract();
		const now = Date.now();
		const start = weekStart(now) - WEEK_MS;
		await joinedBefore(guild.id, start);
		await pickedWeek(guild.id, start, id, officer.id, false);
		// The running week is open too: there a leaver takes their points along.
		await pickedWeek(guild.id, start + WEEK_MS, id, officer.id, false);
		await run(member, id, "rewarded", start + 2 * HOUR);
		await run(officer, id, "rewarded", start + 3 * HOUR);

		const left = await call("POST", `/${guild.tag}/leave`, member);
		expect(left.ok).toBe(true);
		const kicked = await call(
			"DELETE",
			`/${guild.tag}/members/${officer.id}`,
			owner
		);
		expect(kicked.ok).toBe(true);
		// Back in the guild before the close: not counted twice, nor as new.
		expect((await call("POST", `/${guild.tag}/join`, member)).status).toBe(200);

		const weeks = await GuildContractWeekModel.find({ guildId: guild.id })
			.sort({ weekStart: 1 })
			.lean();
		expect(weeks.map((week) => week.left.length)).toEqual([2, 0]);
		await closeEndedGuildContractWeeks(start + WEEK_MS + GUILD_WEEK_GRACE_MS);
		const read = await readGuildWeekScore(guild.id, start);
		expect(read?.members.map((m) => String(m.userId)).sort()).toEqual(
			[member.id, officer.id].sort()
		);
		expect(read?.score).toBe(2 * countedPart(100, pickedGoal(3)));
	});

	test("a run counts in the week it was finished in, not again when it is claimed later", async () => {
		const { guild, member, officer } = await crew();
		const id = await staffContract();
		const start = weekStart(Date.now()) - WEEK_MS;
		const pickedAt = start + HOUR;
		await joinedBefore(guild.id, start - WEEK_MS);
		await pickedWeek(guild.id, start - WEEK_MS, id, officer.id, false);
		await pickedWeek(guild.id, start, id, officer.id, false);
		// Both started the week before. The member finished before this pick and
		// claimed after it; the officer finished after it.
		for (const [user, completedAt] of [
			[member, start - HOUR],
			[officer, pickedAt + HOUR],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one run after the other
			const { _id } = await run(user, id, "rewarded", start - 2 * HOUR);
			await ContractRunModel.updateOne(
				{ _id },
				{ $set: { completedAt: new Date(completedAt), rewardedAt: new Date() } }
			);
		}
		await closeEndedGuildContractWeeks(Date.now());
		const read = await readGuildWeekScore(guild.id, start);
		expect(read?.members.map((m) => String(m.userId))).toEqual([officer.id]);
		expect(read?.score).toBe(countedPart(100, pickedGoal(3)));
	});

	test("a guild that picked nothing has no score", async () => {
		const { guild, member } = await crew();
		const res = await call("GET", `/${guild.tag}/contracts/last-week`, member);
		expect(res.status).toBe(200);
		expect(((await res.json()) as { scores: unknown }).scores).toEqual({
			best: null,
			previous: null,
			week: null,
			you: null,
		});
	});
});

describe("the job", () => {
	test("scores weeks closed before scores existed, and places a week once every guild is in", async () => {
		// Far in the past, so no other test's weeks share these Mondays.
		const before = weekStart(Date.now()) - 40 * WEEK_MS;
		const last = before + WEEK_MS;
		const now = last + WEEK_MS + HOUR;
		const [a, b, c] = await Promise.all([crew(), crew(), crew()]);
		const id = await staffContract();
		for (const x of [a, b, c]) {
			// biome-ignore lint/performance/noAwaitInLoops: one guild at a time
			await joinedBefore(x.guild.id, before);
		}
		await pickedWeek(a.guild.id, before, id, a.owner.id, true);
		await pickedWeek(a.guild.id, last, id, a.owner.id, true);
		// B's week is still open: the week cannot be placed yet.
		await pickedWeek(b.guild.id, last, id, b.owner.id, false);
		await pickedWeek(c.guild.id, last, id, c.owner.id, true);
		await run(a.member, id, "rewarded", before + 2 * HOUR);
		await run(a.member, id, "rewarded", last + 2 * HOUR);
		await run(a.officer, id, "rewarded", last + 3 * HOUR);
		await run(b.owner, id, "rewarded", last + 2 * HOUR);

		expect(await scoreGuildWeeks(now)).toEqual({ placed: 1, scored: 3 });
		const early = await readGuildWeekScore(a.guild.id, last);
		expect(early).toMatchObject({ final: false, of: 1, place: 1 });

		expect(
			(await closeEndedGuildContractWeeks(now)).closed
		).toBeGreaterThanOrEqual(1);
		expect(await scoreGuildWeeks(now)).toEqual({ placed: 3, scored: 0 });
		expect(await scoreGuildWeeks(now)).toEqual({ placed: 0, scored: 0 });

		const goal = pickedGoal(3);
		const one = countedPart(100, goal);
		const [ra, rb, rc, prev] = await Promise.all([
			readGuildWeekScore(a.guild.id, last),
			readGuildWeekScore(b.guild.id, last),
			readGuildWeekScore(c.guild.id, last),
			readGuildWeekScore(a.guild.id, before),
		]);
		expect(ra).toMatchObject({ final: true, of: 2, place: 1, score: 2 * one });
		expect(rb).toMatchObject({ final: true, of: 2, place: 2, score: one });
		expect(rc).toMatchObject({ best: null, of: 2, place: null, score: 0 });
		expect(prev).toMatchObject({ final: true, of: 1, place: 1, score: one });
		expect(await readGuildWeekScore(b.guild.id, before - WEEK_MS)).toBeNull();
	});
});

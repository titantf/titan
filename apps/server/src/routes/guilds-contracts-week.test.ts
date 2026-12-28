// HTTP tests for the week rollover of picked guild contracts: a new week
// starts empty, and last week's bars are frozen when it closes
// (/api/guilds/:tag/contracts/last-week, services/guilds/contract-weeks.ts).
import { afterEach, describe, expect, setSystemTime, test } from "bun:test";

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
const { pickGuildContract } = await import("../services/guilds/contracts");
const { closeEndedGuildContractWeeks, GUILD_WEEK_GRACE_MS } = await import(
	"../services/guilds/contract-weeks"
);

const {
	ContractModel,
	ContractRunModel,
	ContractTaskModel,
	GuildMemberModel,
	GuildModel,
} = db;

registerGuildTestDb();

const HOUR = 3_600_000;

interface WeekBody {
	contracts: {
		contributors: number;
		goal: number;
		progress: number;
		top: { player: { userId: string } }[];
	}[];
}

let seq = 0;
/** A staff contract players can take, with one task. */
async function staffContract(): Promise<string> {
	seq += 1;
	const c = await ContractModel.create({
		enabled: true,
		name: `Guild job ${seq}`,
	});
	await ContractTaskModel.create({
		contractId: c._id,
		description: "Kills",
		goal: 10,
	});
	return String(c._id);
}

describe("week rollover", () => {
	afterEach(() => {
		setSystemTime();
	});

	test("a new week starts empty; last week's bars are frozen when it closes", async () => {
		const { guild, member, officer, owner } = await crew();
		const id = await staffContract();
		// Last week stays open for the first minute of the new one.
		const now = Math.max(
			Date.now(),
			weekStart(Date.now()) + GUILD_WEEK_GRACE_MS
		);
		setSystemTime(now);
		const lastStart = weekStart(now) - WEEK_MS;
		const pickedAt = lastStart + HOUR;
		// Everyone joined well before the pick, so their runs count.
		await GuildMemberModel.updateMany(
			{ guildId: guild.id },
			{ $set: { joinedAt: new Date(lastStart - 3 * 24 * HOUR) } }
		);
		await pickGuildContract(officer, guild.tag, id, pickedAt);

		const run = (
			user: TestUser,
			status: "active" | "rewarded",
			acceptedAt: number
		) =>
			ContractRunModel.create({
				acceptedAt: new Date(acceptedAt),
				contractId: id,
				status,
				steamId: user.steamId,
				userId: user.id,
			});
		await run(member, "rewarded", pickedAt + HOUR);
		const half = await run(officer, "active", pickedAt + 2 * HOUR);
		await ContractTaskModel.create({
			contractId: id,
			description: "Kills",
			goal: 10,
			progress: 5,
			runId: half._id,
		});
		// Finished before the pick, or this week: not last week's bar.
		const early = await run(owner, "rewarded", pickedAt - HOUR);
		await ContractRunModel.updateOne(
			{ _id: early._id },
			{ $set: { updatedAt: new Date(pickedAt - HOUR / 2) } },
			{ timestamps: false }
		);
		await run(owner, "rewarded", weekStart(now) + 1);

		const thisWeek = await call("GET", `/${guild.tag}/contracts`, member);
		expect(((await thisWeek.json()) as WeekBody).contracts).toEqual([]);
		const pool = await call("GET", `/${guild.tag}/contracts/pool`, officer);
		expect(((await pool.json()) as { picksLeft: number }).picksLeft).toBe(3);

		expect(
			(await closeEndedGuildContractWeeks(now)).closed
		).toBeGreaterThanOrEqual(1);
		const members = (await GuildModel.findById(guild.id).lean())?.memberCount;
		const goal = pickedGoal(members ?? 3);
		const expected = countedPart(100, goal) + countedPart(50, goal);

		const res = await call("GET", `/${guild.tag}/contracts/last-week`, member);
		expect(res.status).toBe(200);
		const last = (await res.json()) as WeekBody & { weekStart: string };
		expect(last.weekStart).toBe(new Date(lastStart).toISOString());
		expect(last.contracts).toHaveLength(1);
		const [bar] = last.contracts;
		expect(bar?.goal).toBe(goal);
		expect(bar?.progress).toBe(expected);
		expect(bar?.contributors).toBe(2);
		expect(bar?.top.map((t) => t.player.userId)).toEqual([
			member.id,
			officer.id,
		]);

		// Frozen: a late run of last week does not move the closed bar.
		await run(owner, "rewarded", pickedAt + 3 * HOUR);
		const again = (await (
			await call("GET", `/${guild.tag}/contracts/last-week`, owner)
		).json()) as WeekBody;
		expect(again.contracts[0]?.progress).toBe(expected);
		expect((await closeEndedGuildContractWeeks(now)).closed).toBe(0);
	});

	test("last week with no picks is empty", async () => {
		const { guild, member } = await crew();
		const res = await call("GET", `/${guild.tag}/contracts/last-week`, member);
		expect(res.status).toBe(200);
		expect(((await res.json()) as WeekBody).contracts).toEqual([]);
	});
});

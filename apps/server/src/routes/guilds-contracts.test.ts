// HTTP tests for picked guild contracts (/api/guilds/:tag/contracts*,
// routes/guilds/contracts.ts): pick limits, who may pick and pin, double
// submits, pinning, and the week rollover into last week's results. The
// routes held off with the switch off are covered by
// security/feature-gates.test.ts (every /api/guilds route).
import { describe, expect, test } from "bun:test";

import {
	call,
	crew,
	db,
	errorCode,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const { GUILD_WEEK_PICKS_MAX, pickedGoal } = await import(
	"@hype/contracts/guild-picks-rules"
);
const { countedPart } = await import("@hype/contracts/guilds-rules");
const { WEEK_MS, weekStart } = await import("@hype/contracts/guilds-week");
const { pickGuildContract } = await import("../services/guilds/contracts");
const { closeEndedGuildContractWeeks } = await import(
	"../services/guilds/contract-weeks"
);

const {
	ContractModel,
	ContractRunModel,
	ContractTaskModel,
	GuildContractWeekModel,
	GuildMemberModel,
	GuildModel,
} = db;

registerGuildTestDb();

const HOUR = 3_600_000;

interface WeekBody {
	canManage: boolean;
	contracts: {
		completed: boolean;
		contractId: string;
		contributors: number;
		goal: number;
		pinned: boolean;
		progress: number;
		top: { amount: number; player: { userId: string } }[];
	}[];
	picksMax: number;
}

let seq = 0;
/** A staff contract players can take, with one task. */
async function staffContract(
	extra: Record<string, unknown> = {}
): Promise<string> {
	seq += 1;
	const c = await ContractModel.create({
		enabled: true,
		name: `Guild job ${seq}`,
		...extra,
	});
	await ContractTaskModel.create({
		contractId: c._id,
		description: "Kills",
		goal: 10,
	});
	return String(c._id);
}

const pick = (tag: string, user: TestUser, contractId: string, key?: string) =>
	call("POST", `/${tag}/contracts`, user, { body: { contractId }, key });

const pin = (
	tag: string,
	user: TestUser,
	contractId: string,
	pinned: boolean
) =>
	call("PUT", `/${tag}/contracts/${contractId}/pin`, user, {
		body: { pinned },
	});

const picksOf = async (guildId: string) =>
	(
		await GuildContractWeekModel.findOne({
			guildId,
			weekStart: new Date(weekStart(Date.now())),
		}).lean<{ picks: unknown[] }>()
	)?.picks.length ?? 0;

describe("picking", () => {
	test("an officer picks up to three a week; a fourth and a repeat are refused", async () => {
		const { guild, officer, owner } = await crew();
		const ids = await Promise.all([1, 2, 3, 4].map(() => staffContract()));
		const first = await pick(guild.tag, officer, ids[0] as string);
		expect(first.status).toBe(200);
		const body = (await first.json()) as WeekBody;
		expect(body.canManage).toBe(true);
		expect(body.picksMax).toBe(GUILD_WEEK_PICKS_MAX);
		expect(body.contracts.map((c) => c.contractId)).toEqual([ids[0] as string]);

		const again = await pick(guild.tag, owner, ids[0] as string);
		expect(again.status).toBe(409);
		expect(await errorCode(again)).toBe("GUILD_CONTRACT_ALREADY_PICKED");

		expect((await pick(guild.tag, owner, ids[1] as string)).status).toBe(200);
		expect((await pick(guild.tag, officer, ids[2] as string)).status).toBe(200);
		const pool = await call("GET", `/${guild.tag}/contracts/pool`, officer);
		expect(await pool.json()).toEqual({ items: [], picksLeft: 0 });

		const fourth = await pick(guild.tag, officer, ids[3] as string);
		expect(fourth.status).toBe(409);
		expect(await errorCode(fourth)).toBe("GUILD_CONTRACT_PICKS_FULL");
		expect(await picksOf(guild.id)).toBe(3);
	});

	test("the pool lists enabled staff contracts not picked yet; others cannot be picked", async () => {
		const { guild, officer } = await crew();
		const open = await staffContract();
		const picked = await staffContract();
		const off = await staffContract({ enabled: false });
		const players = await staffContract({ kind: "player" });
		const empty = String(
			(await ContractModel.create({ enabled: true, name: "Nothing to do" }))._id
		);
		expect((await pick(guild.tag, officer, picked)).status).toBe(200);

		const res = await call("GET", `/${guild.tag}/contracts/pool`, officer);
		expect(res.status).toBe(200);
		const pool = (await res.json()) as {
			items: { contractId: string; tasks: string[] }[];
			picksLeft: number;
		};
		const listed = pool.items.map((i) => i.contractId);
		expect(pool.picksLeft).toBe(2);
		expect(listed).toContain(open);
		for (const id of [picked, off, players, empty]) {
			expect(listed).not.toContain(id);
		}
		expect(pool.items.find((i) => i.contractId === open)?.tasks).toEqual([
			"Kills",
		]);
		for (const id of [off, players, empty, "0123456789abcdef01234567"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one refusal at a time
			const refused = await pick(guild.tag, officer, id);
			expect(refused.status).toBe(404);
			expect(await errorCode(refused)).toBe("GUILD_CONTRACT_NOT_IN_POOL");
		}
		expect(await picksOf(guild.id)).toBe(1);
	});
});

describe("who may pick and pin", () => {
	test("members see the week but cannot pick, pin or list the pool", async () => {
		const { guild, member, officer } = await crew();
		const id = await staffContract();
		const other = await staffContract();
		expect((await pick(guild.tag, officer, id)).status).toBe(200);

		const week = await call("GET", `/${guild.tag}/contracts`, member);
		expect(week.status).toBe(200);
		const body = (await week.json()) as WeekBody;
		expect(body.canManage).toBe(false);
		expect(body.contracts).toHaveLength(1);

		const refused = [
			await pick(guild.tag, member, other),
			await pin(guild.tag, member, id, true),
			await call("GET", `/${guild.tag}/contracts/pool`, member),
		];
		expect(refused.map((r) => r.status)).toEqual([403, 403, 403]);
		expect(await Promise.all(refused.map(errorCode))).toEqual([
			"GUILD_RANK_TOO_LOW",
			"GUILD_RANK_TOO_LOW",
			"GUILD_RANK_TOO_LOW",
		]);
		expect(await picksOf(guild.id)).toBe(1);
	});

	test("outsiders and signed-out visitors get nothing", async () => {
		const { guild, officer } = await crew();
		const outsider = await makeUser();
		const id = await staffContract();
		expect((await pick(guild.tag, officer, id)).status).toBe(200);
		const refused = [
			await call("GET", `/${guild.tag}/contracts`, outsider),
			await call("GET", `/${guild.tag}/contracts/last-week`, outsider),
			await call("GET", `/${guild.tag}/contracts/pool`, outsider),
			await pick(guild.tag, outsider, await staffContract()),
			await pin(guild.tag, outsider, id, true),
		];
		expect(refused.map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
		expect(await Promise.all(refused.map(errorCode))).toEqual(
			refused.map(() => "NOT_A_MEMBER")
		);
		const anon = await call("GET", `/${guild.tag}/contracts`, null);
		expect(anon.status).toBe(401);
		const unknown = await call("GET", "/NOPE9/contracts", officer);
		expect(unknown.status).toBe(404);
	});
});

describe("double submits", () => {
	test("the same Idempotency-Key replays the first answer and picks once", async () => {
		const { guild, officer } = await crew();
		const id = await staffContract();
		const key = crypto.randomUUID();
		const a = await pick(guild.tag, officer, id, key);
		const b = await pick(guild.tag, officer, id, key);
		expect(a.status).toBe(200);
		expect(b.status).toBe(200);
		expect(await b.json()).toEqual(await a.json());
		expect(await picksOf(guild.id)).toBe(1);
	});

	test("concurrent picks never pass the limit or pick one contract twice", async () => {
		const { guild, officer, owner } = await crew();
		const id = await staffContract();
		const same = await Promise.all([
			pick(guild.tag, officer, id),
			pick(guild.tag, owner, id),
		]);
		expect(same.filter((r) => r.status === 200)).toHaveLength(1);
		expect(await picksOf(guild.id)).toBe(1);

		const more = await Promise.all([1, 2, 3, 4].map(() => staffContract()));
		const results = await Promise.all(
			more.map((c, i) => pick(guild.tag, i % 2 ? owner : officer, c))
		);
		expect(results.filter((r) => r.status === 200)).toHaveLength(2);
		for (const res of results.filter((r) => r.status !== 200)) {
			expect(res.status).toBe(409);
		}
		expect(await picksOf(guild.id)).toBe(3);
	});
});

describe("pinning", () => {
	test("one pick is pinned at a time and shows first; unpinning clears it", async () => {
		const { guild, officer, owner } = await crew();
		const [a, b] = await Promise.all([staffContract(), staffContract()]);
		expect((await pick(guild.tag, officer, a as string)).status).toBe(200);
		expect((await pick(guild.tag, officer, b as string)).status).toBe(200);

		const pinB = (await (
			await pin(guild.tag, officer, b as string, true)
		).json()) as WeekBody;
		expect(pinB.contracts.map((c) => [c.contractId, c.pinned])).toEqual([
			[b, true],
			[a, false],
		]);
		const pinA = (await (
			await pin(guild.tag, owner, a as string, true)
		).json()) as WeekBody;
		expect(pinA.contracts.map((c) => [c.contractId, c.pinned])).toEqual([
			[a, true],
			[b, false],
		]);
		// Unpinning one that is not pinned leaves the pinned one alone.
		const unpinB = (await (
			await pin(guild.tag, officer, b as string, false)
		).json()) as WeekBody;
		expect(unpinB.contracts[0]?.pinned).toBe(true);
		const unpinA = (await (
			await pin(guild.tag, officer, a as string, false)
		).json()) as WeekBody;
		expect(unpinA.contracts.some((c) => c.pinned)).toBe(false);

		const notPicked = await pin(
			guild.tag,
			officer,
			await staffContract(),
			true
		);
		expect(notPicked.status).toBe(404);
		expect(await errorCode(notPicked)).toBe("GUILD_CONTRACT_NOT_PICKED");
	});
});

describe("week rollover", () => {
	test("a new week starts empty; last week's bars are frozen when it closes", async () => {
		const { guild, member, officer, owner } = await crew();
		const id = await staffContract();
		const now = Date.now();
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
		// Before the pick, or this week: not last week's bar.
		await run(owner, "rewarded", pickedAt - HOUR);
		await run(owner, "rewarded", weekStart(now) + 1);

		const thisWeek = await call("GET", `/${guild.tag}/contracts`, member);
		expect(((await thisWeek.json()) as WeekBody).contracts).toEqual([]);
		const pool = await call("GET", `/${guild.tag}/contracts/pool`, officer);
		expect(((await pool.json()) as { picksLeft: number }).picksLeft).toBe(3);

		expect(await closeEndedGuildContractWeeks(now)).toBeGreaterThanOrEqual(1);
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
		expect(await closeEndedGuildContractWeeks(now)).toBe(0);
	});

	test("last week with no picks is empty", async () => {
		const { guild, member } = await crew();
		const res = await call("GET", `/${guild.tag}/contracts/last-week`, member);
		expect(res.status).toBe(200);
		expect(((await res.json()) as WeekBody).contracts).toEqual([]);
	});
});

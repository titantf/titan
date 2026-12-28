// HTTP tests for picked guild contracts (/api/guilds/:tag/contracts*,
// routes/guilds/contracts.ts): pick limits, who may pick and pin, double
// submits, pinning and the parts of the members.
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

const { GUILD_WEEK_PICKS_MAX } = await import(
	"@hype/contracts/guild-picks-rules"
);
const { countedPart } = await import("@hype/contracts/guilds-rules");
const { WEEK_MS, weekStart } = await import("@hype/contracts/guilds-week");
const { pickGuildContract } = await import("../services/guilds/contracts");

const {
	ContractModel,
	ContractRunModel,
	ContractTaskModel,
	GuildContractWeekModel,
	GuildMemberModel,
} = db;

registerGuildTestDb();

const HOUR = 3_600_000;

interface WeekBody {
	canManage: boolean;
	contracts: {
		completed: boolean;
		contractId: string;
		category: string;
		contributors: number;
		goal: number;
		members?: {
			counted: number;
			countsFrom: string | null;
			player: { userId: string };
			raw: number;
		}[];
		mine: { counted: number; countsFrom?: string; raw: number } | null;
		pinned: boolean;
		progress: number;
		tasks: string[];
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

describe("guild contracts (#853)", () => {
	test("once there are any, only they can be picked, and staff jobs stay out", async () => {
		const { guild, officer } = await crew();
		const staff = await staffContract();
		const own = await staffContract({ name: "War Council", origin: "guild" });
		try {
			const res = await call("GET", `/${guild.tag}/contracts/pool`, officer);
			const pool = (await res.json()) as { items: { contractId: string }[] };
			expect(pool.items.map((i) => i.contractId)).toEqual([own]);
			const refused = await pick(guild.tag, officer, staff);
			expect(refused.status).toBe(404);
			expect(await errorCode(refused)).toBe("GUILD_CONTRACT_NOT_IN_POOL");
			expect((await pick(guild.tag, officer, own)).status).toBe(200);
		} finally {
			// The other tests pick from the staff contracts.
			await ContractModel.deleteOne({ _id: own });
		}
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

describe("the viewer's own part", () => {
	test("each member reads their own points, capped and raw; last week has none", async () => {
		const { guild, member, officer, owner } = await crew();
		const id = await staffContract();
		const now = Date.now();
		const pickedAt = weekStart(now);
		await GuildMemberModel.updateMany(
			{ guildId: guild.id },
			{ $set: { joinedAt: new Date(pickedAt - 3 * 24 * HOUR) } }
		);
		await pickGuildContract(officer, guild.tag, id, pickedAt);
		for (const _ of [1, 2]) {
			// biome-ignore lint/performance/noAwaitInLoops: one finished run after the other
			await ContractRunModel.create({
				acceptedAt: new Date(pickedAt),
				contractId: id,
				status: "rewarded",
				steamId: member.steamId,
				userId: member.id,
			});
		}
		const read = async (user: TestUser, path = "contracts") => {
			const res = await call("GET", `/${guild.tag}/${path}`, user);
			expect(res.status).toBe(200);
			const [contract] = ((await res.json()) as WeekBody).contracts;
			return contract;
		};
		const mine = await read(member);
		const goal = mine?.goal ?? 0;
		expect(mine?.mine).toEqual({ counted: countedPart(200, goal), raw: 200 });
		expect(mine?.mine?.counted).toBeLessThan(200);
		expect(mine?.tasks).toEqual(["Kills"]);
		expect(mine?.category).toBe("job");
		expect((await read(owner))?.mine).toEqual({ counted: 0, raw: 0 });

		await GuildContractWeekModel.updateOne(
			{ guildId: guild.id },
			{ $set: { weekStart: new Date(pickedAt - WEEK_MS) } }
		);
		expect((await read(member, "contracts/last-week"))?.mine).toBeNull();
	});

	test("every member is listed with their part, and a new member with the time they start to count", async () => {
		const { guild, member, officer, owner } = await crew();
		const id = await staffContract();
		const now = Date.now();
		const pickedAt = weekStart(now);
		await GuildMemberModel.updateMany(
			{ guildId: guild.id },
			{ $set: { joinedAt: new Date(pickedAt - 3 * 24 * HOUR) } }
		);
		await pickGuildContract(officer, guild.tag, id, pickedAt);
		await ContractRunModel.create({
			acceptedAt: new Date(pickedAt),
			contractId: id,
			status: "rewarded",
			steamId: member.steamId,
			userId: member.id,
		});
		// The owner joined two hours ago: their runs count 22 hours from now.
		const joinedAt = now - 2 * HOUR;
		await GuildMemberModel.updateOne(
			{ guildId: guild.id, userId: owner.id },
			{ $set: { joinedAt: new Date(joinedAt) } }
		);
		const res = await call("GET", `/${guild.tag}/contracts`, member);
		const [contract] = ((await res.json()) as WeekBody).contracts;
		const members = contract?.members ?? [];
		expect(members.map((m) => m.player.userId).sort()).toEqual(
			[member.id, officer.id, owner.id].sort()
		);
		const [first] = members;
		expect(first?.player.userId).toBe(member.id);
		expect(first?.raw).toBe(100);
		expect(first?.counted).toBe(countedPart(100, contract?.goal ?? 0));
		expect(first?.countsFrom).toBeNull();
		const late = members.find((m) => m.player.userId === owner.id);
		expect(late?.counted).toBe(0);
		expect(late?.countsFrom).toBe(new Date(joinedAt + 24 * HOUR).toISOString());
		expect(
			members.find((m) => m.player.userId === officer.id)?.countsFrom
		).toBeNull();
		// The owner's own card says when their runs start to count.
		const ownerView = await call("GET", `/${guild.tag}/contracts`, owner);
		const [theirs] = ((await ownerView.json()) as WeekBody).contracts;
		expect(theirs?.mine).toEqual({
			counted: 0,
			countsFrom: new Date(joinedAt + 24 * HOUR).toISOString(),
			raw: 0,
		});
		expect(contract?.mine).toEqual({ counted: first?.counted ?? -1, raw: 100 });

		await GuildContractWeekModel.updateOne(
			{ guildId: guild.id },
			{ $set: { weekStart: new Date(pickedAt - WEEK_MS) } }
		);
		const last = await call("GET", `/${guild.tag}/contracts/last-week`, member);
		const [closed] = ((await last.json()) as WeekBody).contracts;
		expect(closed?.members).toBeUndefined();
	});
});

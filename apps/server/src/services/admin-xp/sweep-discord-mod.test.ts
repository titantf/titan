// The scheduled Discord moderation count (#1362): a new audit log entry makes
// one ledger row, a second run writes nothing, and only a good run moves the
// saved position.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import type { AuditEntry } from "./backfill-discord";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	AccountModel,
	AdminXpEventModel,
	JobRunModel,
	mongoose,
	ServerLogModel,
} = await import("@hype/db");
await import("../../services");
const { runJob } = await import("../../jobs/runner");
const { snowflakeTime } = await import("./backfill-discord");
const { OVERLAP_MS, sweepDiscordModXp } = await import("./sweep-discord-mod");
const { makeXpUser } = await import("./testing");

const JOB = "test-discord-mod";
const MOD_DISCORD_ID = "420000000000000001";
const HOUR = 3_600_000;
const DISCORD_EPOCH_MS = 1_420_070_400_000;
const idAt = (ms: number) => String(BigInt(ms - DISCORD_EPOCH_MS) * 4_194_304n);

/** The audit log Discord answers with, or the status it refuses with. */
let entries: AuditEntry[] = [];
let refuse = 0;
let calls = 0;

const fakeFetch = Object.assign((input: string | URL | Request) => {
	calls += 1;
	if (refuse) {
		return Promise.resolve(
			Response.json({ retry_after: 0 }, { status: refuse })
		);
	}
	const url = new URL(input instanceof Request ? input.url : String(input));
	const type = Number(url.searchParams.get("action_type"));
	return Promise.resolve(
		Response.json({
			audit_log_entries: entries.filter((e) => e.action_type === type),
		})
	);
}, fetch) as typeof fetch;

const discord = { fetch: fakeFetch, guildId: "774245035615977473", token: "t" };

const run = (deps: typeof discord | null = discord) =>
	runJob(
		{
			name: JOB,
			run: (ctx) =>
				sweepDiscordModXp({
					discord: deps,
					jobName: ctx.name,
					now: ctx.startedAt,
				}),
			schedule: "53 */4 * * *",
		},
		"manual"
	);

const positionOf = async () =>
	(await JobRunModel.findOne({ name: JOB }).lean())?.position ?? null;

const kick = (ms: number): AuditEntry => ({
	action_type: 20,
	id: idAt(ms),
	target_id: "7",
	user_id: MOD_DISCORD_ID,
});

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all([AdminXpEventModel.init(), JobRunModel.init()]);
	const mod = await makeXpUser("mod");
	await AccountModel.collection.insertOne({
		accountId: MOD_DISCORD_ID,
		createdAt: new Date(),
		providerId: "discord",
		updatedAt: new Date(),
		userId: mod.userId,
	});
}, 120_000);

beforeEach(async () => {
	entries = [];
	refuse = 0;
	calls = 0;
	await Promise.all([
		AdminXpEventModel.deleteMany({}),
		JobRunModel.deleteMany({}),
		ServerLogModel.collection.deleteMany({}),
	]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("sweepDiscordModXp", () => {
	test("a new audit log entry makes one row, a second run writes nothing", async () => {
		const entry = kick(Date.now() - HOUR);
		entries = [entry];
		expect(await run()).toMatchObject({
			result: { status: "ok", written: 1 },
			status: "ok",
		});
		const first = await positionOf();
		expect(first).toBeInstanceOf(Date);

		expect(await run()).toMatchObject({
			result: { skipped: 1, status: "ok", written: 0 },
			status: "ok",
		});
		const rows = await AdminXpEventModel.find({}).lean();
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			key: `discord_mod:audit:${entry.id}:grant`,
			source: "discord_mod",
		});
		expect(rows[0]?.createdAt).toEqual(snowflakeTime(entry.id));
		// Only the run that wrote something left a server log line.
		expect(await ServerLogModel.countDocuments({})).toBe(1);
		expect((await positionOf())?.getTime()).toBeGreaterThanOrEqual(
			first?.getTime() ?? Number.POSITIVE_INFINITY
		);
	});

	test("reads from its position with the overlap, not everything again", async () => {
		await run();
		const now = Date.now();
		entries = [kick(now - HOUR), kick(now - OVERLAP_MS - HOUR)];
		expect(await run()).toMatchObject({ result: { written: 1 } });
	});

	test("a failed run keeps its position and the next one catches up", async () => {
		await run();
		const before = await positionOf();
		entries = [kick(Date.now() - HOUR)];

		refuse = 500;
		expect(await run()).toMatchObject({ status: "error" });
		expect(await positionOf()).toEqual(before);

		for (const status of [403, 429]) {
			refuse = status;
			// biome-ignore lint/performance/noAwaitInLoops: one run at a time (job lock)
			expect(await run()).toMatchObject({
				result: { status: "unavailable", written: 0 },
				status: "ok",
			});
			expect(await positionOf()).toEqual(before);
		}
		expect(await AdminXpEventModel.countDocuments({})).toBe(0);

		refuse = 0;
		expect(await run()).toMatchObject({ result: { written: 1 } });
		expect(await positionOf()).not.toEqual(before);
	});

	test("without the bot token or server id it is off", async () => {
		expect(await run(null)).toMatchObject({
			result: { status: "off", written: 0 },
			status: "ok",
		});
		expect(calls).toBe(0);
		expect(await positionOf()).toBeNull();
	});
});

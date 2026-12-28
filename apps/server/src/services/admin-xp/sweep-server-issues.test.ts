// Admin XP for game server issues (#1164): a staff member's game server bug
// ticket pays them once its GitHub issue is closed as fixed; reopened or
// "not planned" takes it back. GitHub is a fake here.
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
import type { XpUser } from "./testing";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { AdminXpEventModel, BugReportModel, mongoose } = await import(
	"@hype/db"
);
await import("../../services");
const { SERVER_ISSUE_BATCH, sweepServerIssueXp } = await import(
	"./sweep-server-issues"
);
const { makeXpUser } = await import("./testing");

const now = new Date("2026-12-20T20:00:00Z");
const closedAt = "2026-12-19T10:00:00Z";
let seq = 70_000;

/** Issue number → what GitHub says about it. */
const issues = new Map<number, { state: string; state_reason?: string }>();
const calls: string[] = [];

const fakeFetch = ((url: string | URL | Request) => {
	const href = String(url);
	calls.push(href);
	const issue = issues.get(Number(href.split("/").pop()));
	if (!issue) {
		return Promise.resolve(new Response("{}", { status: 404 }));
	}
	return Promise.resolve(Response.json({ ...issue, closed_at: closedAt }));
}) as unknown as typeof fetch;

const deps = { fetch: fakeFetch, now, repo: "test/repo", token: "test" };

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await AdminXpEventModel.deleteMany({});
	await BugReportModel.deleteMany({});
	issues.clear();
	calls.length = 0;
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const xpOf = async (userId: XpUser["userId"]) =>
	(await AdminXpEventModel.find({ userId }).lean()).reduce(
		(sum, r) => sum + r.xp,
		0
	);

/** A bug report by `owner` filed as GitHub issue `issue`. */
async function filed(
	owner: XpUser,
	issue: number,
	fields: Record<string, unknown> = {}
): Promise<void> {
	seq += 1;
	await BugReportModel.collection.insertOne({
		category: "Server Bug",
		createdAt: now,
		github: { filedAt: new Date("2026-12-18T00:00:00Z"), issue },
		message: "test",
		number: seq,
		status: 1,
		subject: "test",
		updatedAt: now,
		userId: owner.userId,
		...fields,
	});
}

describe("sweepServerIssueXp", () => {
	test("off without a token", async () => {
		const result = await sweepServerIssueXp({ ...deps, token: "" });
		expect(result.off).toBe(true);
	});

	test("fixed pays the staff reporter once; reopened takes it back", async () => {
		const mod = await makeXpUser("mod");
		await filed(mod, 101);
		issues.set(101, { state: "closed", state_reason: "completed" });
		expect((await sweepServerIssueXp(deps)).granted).toBe(1);
		expect((await sweepServerIssueXp(deps)).granted).toBe(0);
		expect(await xpOf(mod.userId)).toBe(30);
		issues.set(101, { state: "open" });
		expect((await sweepServerIssueXp(deps)).takenBack).toBe(1);
		expect(await xpOf(mod.userId)).toBe(0);
		issues.set(101, { state: "closed", state_reason: "completed" });
		calls.length = 0;
		await sweepServerIssueXp(deps);
		expect(calls).toHaveLength(0);
		expect(await xpOf(mod.userId)).toBe(0);
	});

	test("open or not planned pays nothing", async () => {
		const mod = await makeXpUser("mod");
		await filed(mod, 102);
		await filed(mod, 103);
		issues.set(102, { state: "open" });
		issues.set(103, { state: "closed", state_reason: "not_planned" });
		await sweepServerIssueXp(deps);
		expect(await xpOf(mod.userId)).toBe(0);
	});

	test("only staff, game server issues, first reports, recent", async () => {
		const mod = await makeXpUser("mod");
		const player = await makeXpUser();
		await filed(player, 104);
		await filed(mod, 105, { category: "Website Bug" });
		await filed(mod, 106, {
			github: { duplicateOf: 1, filedAt: now, issue: 106 },
		});
		await filed(mod, 107, {
			github: { filedAt: new Date("2026-01-01T00:00:00Z"), issue: 107 },
		});
		for (const n of [104, 105, 106, 107]) {
			issues.set(n, { state: "closed", state_reason: "completed" });
		}
		await sweepServerIssueXp(deps);
		expect(calls).toHaveLength(0);
		expect(await AdminXpEventModel.countDocuments({})).toBe(0);
	});

	test("more issues than one run can ask: every one gets its turn", async () => {
		const mod = await makeXpUser("mod");
		const count = SERVER_ISSUE_BATCH + 10;
		for (let i = 0; i < count; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the tickets are filed one after the other
			await filed(mod, 200 + i);
			issues.set(200 + i, { state: "open" });
		}
		const nextHour = new Date(now.getTime() + 3_600_000);
		expect((await sweepServerIssueXp(deps)).checked).toBe(SERVER_ISSUE_BATCH);
		await sweepServerIssueXp({ ...deps, now: nextHour });
		expect(new Set(calls).size).toBe(count);
	});

	test("a bug sent from the game counts whatever its category", async () => {
		const mod = await makeXpUser("mod");
		await filed(mod, 108, { category: "General Bug", source: "game" });
		issues.set(108, { state: "closed", state_reason: "completed" });
		await sweepServerIssueXp(deps);
		expect(await xpOf(mod.userId)).toBe(30);
	});
});

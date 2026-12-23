// Bug tickets open GitHub issues (#972): filed once, the same bug within 24 h
// becomes a comment, staff tests and "Don't file" are left out, failures are
// retried by the job, and nothing is posted without a token.
// bun test apps/server/src/services/support  (local replica set, throwaway db)
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	GameServerModel,
	mongoose,
	SupportTicketModel,
	TICKET_STATUS,
	UserModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import type { IssueDeps } from "./github-issue-api";
import {
	filePendingIssues,
	fileTicketIssue,
	MAX_ATTEMPTS,
	SLOW_ATTEMPTS,
	SLOW_RETRY_MS,
	setTicketIssueFiling,
} from "./github-issues";
import { type Actor, getTicketThread, openTicket } from "./tickets";

const DB_URL = process.env.SUPPORT_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
setDefaultTimeout(60_000);

const STEAM_ID = "76561198012345678";
const oid = () => new mongoose.Types.ObjectId().toHexString();
const player = (): Actor => ({
	name: "Player",
	role: "user",
	steamId: STEAM_ID,
	userId: oid(),
});

interface Call {
	body: Record<string, unknown>;
	headers: Record<string, string>;
	url: string;
}

/**
 * A fake GitHub: records posts, numbers new issues from 100. `fail` answers
 * every request 401; `lose` posts are taken but answered 502 (a lost answer).
 */
function fakeGithub(fail = false, lose = 0) {
	const calls: Call[] = [];
	const gets: string[] = [];
	const made: {
		body: string;
		html_url: string;
		number?: number;
		on: string;
	}[] = [];
	let next = 100;
	let toLose = lose;
	const answer = (url: string, init: RequestInit): Response => {
		if (fail) {
			calls.push({ body: {}, headers: {}, url });
			return Response.json({ message: "Bad credentials" }, { status: 401 });
		}
		if (init.method === "GET") {
			gets.push(url);
			const on = new URL(url).pathname;
			return Response.json(made.filter((m) => m.on === on));
		}
		const body = JSON.parse(String(init.body));
		calls.push({ body, headers: init.headers as Record<string, string>, url });
		const on = new URL(url).pathname;
		let reply: Record<string, unknown>;
		if (url.endsWith("/comments")) {
			reply = { html_url: `${url}#c${calls.length}`, id: calls.length };
		} else {
			next += 1;
			reply = {
				html_url: `https://github.com/o/r/issues/${next}`,
				number: next,
			};
		}
		made.push({
			body: String(body.body),
			on,
			...(reply as { html_url: string }),
		});
		if (toLose > 0) {
			toLose -= 1;
			return Response.json({ message: "Server Error" }, { status: 502 });
		}
		return Response.json(reply, { status: 201 });
	};
	const doFetch = ((url: string, init: RequestInit) =>
		Promise.resolve(answer(url, init))) as unknown as typeof fetch;
	const deps: IssueDeps = { fetch: doFetch, repo: "o/r", token: "gh-test" };
	return { calls, deps, gets };
}

const gameBug = (actor: Actor, map = "mvm_coaltown", message?: string) =>
	openTicket({
		actor,
		category: "Item/Loot Bug",
		message: message ?? `The crate gave nothing (me: ${STEAM_ID})`,
		source: "game",
		subject: `Item/Loot Bug (${map} Wave 2 @ 203.0.113.7:27015)`,
	});

const githubOf = async (number: number) =>
	(await SupportTicketModel.findOne({ number }).lean())?.github;

beforeAll(async () => {
	process.env.NODE_ENV = "test";
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await SupportTicketModel.createIndexes();
}, 120_000);

beforeEach(async () => {
	await SupportTicketModel.deleteMany({});
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("GitHub issues of bug tickets", () => {
	test("a bug ticket opens one issue, without personal data", async () => {
		const gh = fakeGithub();
		const t = await gameBug(player());
		const first = await fileTicketIssue(t.number, gh.deps);
		expect(first).toMatchObject({ issue: 101, state: "filed" });
		expect(await fileTicketIssue(t.number, gh.deps)).toEqual({ state: "busy" });
		expect(gh.calls).toHaveLength(1);
		const [call] = gh.calls;
		expect(call?.url).toBe("https://api.github.com/repos/o/r/issues");
		expect(call?.headers.authorization).toBe("Bearer gh-test");
		expect(call?.body.labels).toEqual([
			"type:bug",
			"needs-repro",
			"area:game-server",
		]);
		const text = `${call?.body.title}\n${call?.body.body}`;
		expect(text).toContain("mvm_coaltown");
		expect(text).toContain(`/admin/support/tickets/${t.number}`);
		expect(text).not.toContain(STEAM_ID);
		expect(text).not.toContain("203.0.113.7");
		expect(await githubOf(t.number)).toMatchObject({
			issue: 101,
			url: "https://github.com/o/r/issues/101",
		});
	});

	test("the issue names the server, and leaves out the player's name", async () => {
		const userId = new mongoose.Types.ObjectId();
		await UserModel.collection.insertOne({
			_id: userId,
			email: "crate-fan@example.test",
			name: "Crate Fan",
			role: "user",
		});
		await GameServerModel.create({
			address: "203.0.113.9:27015",
			alias: "titan.tf HK | x1000",
		});
		const report = (server: string, map: string) =>
			openTicket({
				actor: { ...player(), userId: String(userId) },
				category: "Server Bug",
				message: "Crate Fan here, the server froze",
				source: "game",
				subject: `Server Bug (${map} @ ${server})`,
			});
		const gh = fakeGithub();
		// The subject holds the server's name; before 19 Dec 2026 its address.
		const named = await report("titan.tf HK | x1000", "pl_upward");
		const byAddress = await report("203.0.113.9:27015", "pl_badwater");
		await fileTicketIssue(named.number, gh.deps);
		await fileTicketIssue(byAddress.number, gh.deps);
		expect(gh.calls).toHaveLength(2);
		for (const call of gh.calls) {
			const text = `${call.body.title}\n${call.body.body}`;
			expect(text).toContain("**Server:** titan.tf HK | x1000");
			expect(text).toContain("the server froze");
			expect(text).not.toContain("Crate Fan");
			expect(text).not.toContain("203.0.113.9");
		}
	});

	test("the same bug within 24 h is a comment on the first issue", async () => {
		const gh = fakeGithub();
		const a = await gameBug(player());
		await fileTicketIssue(a.number, gh.deps);
		const b = await gameBug(player());
		expect(await fileTicketIssue(b.number, gh.deps)).toMatchObject({
			issue: 101,
			of: a.number,
			state: "duplicate",
		});
		expect(gh.calls[1]?.url).toBe(
			"https://api.github.com/repos/o/r/issues/101/comments"
		);
		expect(await githubOf(b.number)).toMatchObject({
			duplicateOf: a.number,
			issue: 101,
		});
		// Another map, or a report more than a day later: an issue of its own.
		const c = await gameBug(player(), "mvm_decoy");
		expect(await fileTicketIssue(c.number, gh.deps)).toMatchObject({
			issue: 102,
			state: "filed",
		});
		const d = await gameBug(player());
		const later = new Date(Date.now() + 25 * 3_600_000);
		expect(
			await fileTicketIssue(d.number, { ...gh.deps, now: later })
		).toMatchObject({ issue: 103, state: "filed" });
	});

	test("staff tests and other categories are left out", async () => {
		const gh = fakeGithub();
		const staffId = new mongoose.Types.ObjectId();
		await UserModel.collection.insertOne({
			_id: staffId,
			email: "staff@example.test",
			name: "Staff",
			role: "admin",
		});
		const staffTest = await gameBug(
			{ ...player(), userId: String(staffId) },
			"mvm_coaltown",
			"test of the report menu"
		);
		expect(await fileTicketIssue(staffTest.number, gh.deps)).toEqual({
			reason: "staff-test",
			state: "skipped",
		});
		// A player's words "test" are no staff test.
		const playerTest = await gameBug(
			player(),
			"mvm_decoy",
			"I tested it twice"
		);
		expect(await fileTicketIssue(playerTest.number, gh.deps)).toMatchObject({
			state: "filed",
		});
		const general = await openTicket({
			actor: player(),
			category: "General",
			message: "hi",
			subject: "hi",
		});
		expect(await fileTicketIssue(general.number, gh.deps)).toMatchObject({
			state: "skipped",
		});
		expect(gh.calls).toHaveLength(1);
	});

	test("a post GitHub took but whose answer was lost is not posted again", async () => {
		const gh = fakeGithub(false, 1);
		const t = await gameBug(player());
		expect(await fileTicketIssue(t.number, gh.deps)).toMatchObject({
			state: "error",
		});
		expect(await fileTicketIssue(t.number, gh.deps)).toMatchObject({
			issue: 101,
			state: "filed",
		});
		expect(gh.calls).toHaveLength(1);
		expect(gh.gets[0]).toContain("/issues?state=all&since=");
		expect(await githubOf(t.number)).toMatchObject({ issue: 101 });

		// The same for the comment on the first ticket's issue.
		const dupe = fakeGithub(false, 0);
		const a = await gameBug(player(), "mvm_decoy");
		await fileTicketIssue(a.number, dupe.deps);
		const b = await gameBug(player(), "mvm_decoy");
		const lossy = fakeGithub(false, 1);
		expect(await fileTicketIssue(b.number, lossy.deps)).toMatchObject({
			state: "error",
		});
		expect(await fileTicketIssue(b.number, lossy.deps)).toMatchObject({
			issue: 101,
			state: "duplicate",
		});
		expect(lossy.calls).toHaveLength(1);
	});

	test("a refused post (4xx) leaves nothing to look up", async () => {
		const gh = fakeGithub(true);
		const t = await gameBug(player());
		await fileTicketIssue(t.number, gh.deps);
		expect((await githubOf(t.number))?.postedAt).toBeUndefined();
	});

	test("nothing is posted without a token", async () => {
		const gh = fakeGithub();
		const t = await gameBug(player());
		const off = { ...gh.deps, token: "" };
		expect(await fileTicketIssue(t.number, off)).toEqual({ state: "off" });
		expect(await filePendingIssues(off)).toEqual({ off: 1 });
		expect(gh.calls).toHaveLength(0);
		expect(await githubOf(t.number)).toBeUndefined();
	});

	test("the job files open bug tickets (backfill), slows down after failures and stops in the end", async () => {
		const closed = await gameBug(player(), "pl_upward");
		await SupportTicketModel.updateOne(
			{ _id: closed._id },
			{ status: TICKET_STATUS.closed }
		);
		const open = await gameBug(player(), "pl_badwater");
		const broken = fakeGithub(true);
		for (let i = 0; i < MAX_ATTEMPTS + 2; i += 1) {
			const now = new Date(Date.now() + i * 10 * 60_000);
			// biome-ignore lint/performance/noAwaitInLoops: runs one after another, like the job
			await filePendingIssues({ ...broken.deps, now });
		}
		expect(broken.calls).toHaveLength(MAX_ATTEMPTS);
		expect((await githubOf(open.number))?.error).toContain("401");
		// Then one try each time the slow wait is over, and none at the end.
		for (let i = 0; i < SLOW_ATTEMPTS + 2; i += 1) {
			const now = new Date(Date.now() + SLOW_RETRY_MS + 60_000);
			// biome-ignore lint/performance/noAwaitInLoops: runs one after another, like the job
			await filePendingIssues({ ...broken.deps, now });
		}
		expect(broken.calls).toHaveLength(MAX_ATTEMPTS + SLOW_ATTEMPTS);

		// Staff "File on GitHub" resets the tries and files it now.
		const gh = fakeGithub();
		expect(
			await setTicketIssueFiling(open.number, true, gh.deps)
		).toMatchObject({
			error: null,
			issue: 101,
		});
		expect(await filePendingIssues(gh.deps)).toEqual({});
		expect(await githubOf(closed.number)).toBeUndefined();
	});

	test("staff can say Don't file; the staff ticket page shows the issue", async () => {
		const gh = fakeGithub();
		const t = await gameBug(player());
		expect(await setTicketIssueFiling(t.number, false, gh.deps)).toMatchObject({
			issue: null,
			skip: "staff",
		});
		expect(await filePendingIssues(gh.deps)).toEqual({});
		await setTicketIssueFiling(t.number, true, gh.deps);
		const staff: Actor = { ...player(), role: "mod" };
		const thread = await getTicketThread(t.number, staff, true);
		expect(thread.ticket.github).toMatchObject({ issue: 101, skip: null });
		const owner = await SupportTicketModel.findOne({ number: t.number }).lean();
		const own = await getTicketThread(t.number, {
			...player(),
			userId: String(owner?.userId),
		});
		expect("github" in own.ticket).toBe(false);
		await expect(
			setTicketIssueFiling(
				(
					await openTicket({
						actor: player(),
						category: "General",
						message: "m",
						subject: "s",
					})
				).number,
				false
			)
		).rejects.toMatchObject({ status: 409 });
	});
});

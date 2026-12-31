// Contributor levels (#676) against a fake GitHub search API: what counts
// (merged pull requests, issues closed as completed, by the linked GitHub id,
// in titantf), GitHub's totals for a big account, the dry run, a rerun that changes nothing, a login
// GitHub cannot search, and a failed request that writes nothing.
//   cd apps/server && bun test src/services/github/contributor-levels.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { AccountModel, mongoose, UserModel } from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
	SERVER_TEST_SCOPE,
	testDatabaseName,
} from "../../testing/db";
import {
	searchUrl,
	syncContributorLevels,
	totalUrls,
} from "./contributor-levels";
import { GithubApiError, type GithubFetch } from "./contributors";

const REPO = "https://api.github.com/repos/titantf/titan";

interface Item {
	labels?: string[];
	merged?: boolean;
	pr?: boolean;
	reason?: string | null;
	repo?: string;
	userId?: number;
	userType?: string;
}
const reasonOf = (i: Item) => (i.reason === undefined ? "completed" : i.reason);
const item = (i: Item) => ({
	labels: (i.labels ?? []).map((name) => ({ name })),
	repository_url: i.repo ?? REPO,
	state_reason: i.pr ? null : reasonOf(i),
	user: { id: i.userId ?? 101, type: i.userType ?? "User" },
	...(i.pr
		? { pull_request: { merged_at: i.merged ? "2026-12-01T00:00:00Z" : null } }
		: {}),
});

interface FakePage {
	body?: unknown;
	status?: number;
}

function fakeGithub(pages: Record<string, FakePage>) {
	const calls: string[] = [];
	const fetch: GithubFetch = (url) => {
		calls.push(url);
		const page = pages[url];
		if (!page) {
			return Promise.resolve(new Response("Not Found", { status: 404 }));
		}
		return Promise.resolve(
			Response.json(page.body ?? {}, { status: page.status ?? 200 })
		);
	};
	return { calls, fetch };
}

/** A finished search; `total` when GitHub matched more than it sent. */
const results = (items: ReturnType<typeof item>[], total = items.length) => ({
	incomplete_results: false,
	items,
	total_count: total,
});

const noWait = () => Promise.resolve();

let seq = 0;
async function linkedPlayer(githubId: number, username: string) {
	seq += 1;
	const steamId = `7656119${String(8_200_000_000 + seq).padStart(10, "0")}`;
	const user = await UserModel.create({
		email: `${steamId}@steam.invalid`,
		name: `lv-${seq}`,
		steamId,
	});
	const now = new Date();
	await AccountModel.collection.insertOne({
		accountId: String(githubId),
		createdAt: now,
		providerId: "github",
		updatedAt: now,
		userId: user._id,
		username,
	});
	return String(user._id);
}

const countsOf = async (userId: string) => {
	const row = await AccountModel.findOne({
		providerId: "github",
		userId: new mongoose.Types.ObjectId(userId),
	}).lean();
	return {
		completedIssues: row?.githubCompletedIssues,
		mergedPrs: row?.githubMergedPrs,
	};
};

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	if (mongoose.connection.name !== testDatabaseName(SERVER_TEST_SCOPE)) {
		throw new Error(`Refusing to run against ${mongoose.connection.name}`);
	}
	await resetTestDatabase();
}, 60_000);

beforeEach(async () => {
	await Promise.all([AccountModel.deleteMany({}), UserModel.deleteMany({})]);
});

afterAll(async () => {
	if (mongoose.connection.name === testDatabaseName(SERVER_TEST_SCOPE)) {
		await clearTestDatabase();
	}
	await mongoose.disconnect();
});

describe("syncContributorLevels", () => {
	test("counts merged pull requests and completed issues", async () => {
		const alice = await linkedPlayer(101, "alice");
		const github = fakeGithub({
			[searchUrl("alice")]: {
				body: results([
					item({ merged: true, pr: true }),
					item({ merged: true, pr: true }),
					item({ merged: false, pr: true }), // closed unmerged
					item({}),
					item({}),
					item({ reason: null }), // closed before reasons existed
					item({ reason: "not_planned" }),
					item({ reason: "duplicate" }),
					item({ labels: ["Duplicate"] }),
					item({ labels: ["wontfix"], merged: true, pr: true }),
					item({ userId: 999 }), // a login taken over by someone else
					item({ userType: "Bot" }),
					item({ repo: "https://api.github.com/repos/other/titan" }),
				]),
			},
		});
		const result = await syncContributorLevels({
			fetch: github.fetch,
			token: "t",
			wait: noWait,
		});
		expect(result).toMatchObject({ changed: 1, checked: 1, skipped: 0 });
		expect(await countsOf(alice)).toEqual({ completedIssues: 3, mergedPrs: 2 });
		// 2 × 3 + 3 = 9 points: Tinkerer.
		expect(result.levels).toEqual({ "2": 1 });
		expect(github.calls).toEqual([searchUrl("alice")]);
		expect(new URL(github.calls[0] ?? "").searchParams.get("q")).toContain(
			"org:titantf is:public is:closed author:alice"
		);
	});

	test("a closed pull request with the label landed counts as merged, once", async () => {
		const cases: [Item, number][] = [
			[{ labels: ["Landed"], merged: false }, 1],
			[{ labels: ["area:web"], merged: false }, 0],
			[{ labels: ["landed"], merged: true }, 1],
			[{ labels: ["landed", "duplicate"], merged: false }, 0],
			[{ labels: ["landed", "invalid"], merged: true }, 0],
		];
		const items: ReturnType<typeof item>[] = [];
		const kim = await linkedPlayer(112, "kim");
		const github = fakeGithub({
			[searchUrl("kim")]: {
				get body() {
					return results(items);
				},
			},
		});
		let expected = 0;
		for (const [pull, counted] of cases) {
			items.push(item({ ...pull, pr: true, userId: 112 }));
			expected += counted;
			// biome-ignore lint/performance/noAwaitInLoops: each run counts one pull request more
			await syncContributorLevels({
				fetch: github.fetch,
				token: "t",
				wait: noWait,
			});
			expect(await countsOf(kim)).toEqual({
				completedIssues: 0,
				mergedPrs: expected,
			});
		}
		// The label is for pull requests: an issue closed as not planned stays out.
		items.push(
			item({ labels: ["landed"], reason: "not_planned", userId: 112 })
		);
		await syncContributorLevels({
			fetch: github.fetch,
			token: "t",
			wait: noWait,
		});
		expect(await countsOf(kim)).toEqual({ completedIssues: 0, mergedPrs: 2 });
	});

	test("an account with more than a page takes GitHub's totals, in four requests", async () => {
		const ivan = await linkedPlayer(110, "ivan");
		const totals = totalUrls("ivan");
		const one = [item({ userId: 110 })];
		const github = fakeGithub({
			[searchUrl("ivan")]: { body: results(one, 25_000) },
			[totals.completedIssues]: { body: results(one, 24_000) },
			[totals.landedPrs]: { body: results([], 2) },
			[totals.mergedPrs]: { body: results(one, 55) },
		});
		await syncContributorLevels({
			fetch: github.fetch,
			token: "t",
			wait: noWait,
		});
		expect(await countsOf(ivan)).toEqual({
			completedIssues: 24_000,
			mergedPrs: 57,
		});
		expect(github.calls).toHaveLength(4);
		// The same rules as for a small account.
		const asked = (url: string) => new URL(url).searchParams.get("q") ?? "";
		expect(asked(totals.completedIssues)).toContain(
			"org:titantf is:public is:closed author:ivan is:issue reason:completed"
		);
		for (const url of Object.values(totals)) {
			expect(asked(url)).toContain('-label:"duplicate"');
			expect(asked(url)).toContain('-label:"won\'t fix"');
		}
	});

	test("a big account that took over the login counts nothing", async () => {
		const nina = await linkedPlayer(115, "nina");
		const github = fakeGithub({
			[searchUrl("nina")]: { body: results([item({ userId: 999 })], 5000) },
		});
		await syncContributorLevels({
			fetch: github.fetch,
			token: "t",
			wait: noWait,
		});
		expect(await countsOf(nina)).toEqual({ completedIssues: 0, mergedPrs: 0 });
		// Not the totals: those would be the other account's.
		expect(github.calls).toEqual([searchUrl("nina")]);
	});

	test("a dry run writes nothing; a rerun writes the same numbers", async () => {
		const bob = await linkedPlayer(102, "bob");
		const github = fakeGithub({
			[searchUrl("bob")]: {
				body: results([item({ merged: true, pr: true, userId: 102 })]),
			},
		});
		const options = { fetch: github.fetch, token: "t", wait: noWait };
		const dry = await syncContributorLevels({ ...options, write: false });
		expect(dry).toMatchObject({ changed: 1, written: 0 });
		expect(await countsOf(bob)).toEqual({
			completedIssues: undefined,
			mergedPrs: undefined,
		});
		await syncContributorLevels(options);
		const again = await syncContributorLevels(options);
		expect(again.changed).toBe(0);
		expect(await countsOf(bob)).toEqual({ completedIssues: 0, mergedPrs: 1 });
	});

	test("a login GitHub cannot search keeps its counts; others go on", async () => {
		const gone = await linkedPlayer(103, "renamed-away");
		await AccountModel.updateOne(
			{ userId: new mongoose.Types.ObjectId(gone) },
			{ $set: { githubCompletedIssues: 4, githubMergedPrs: 1 } }
		);
		const carol = await linkedPlayer(104, "carol");
		const github = fakeGithub({
			[searchUrl("renamed-away")]: { body: { message: "x" }, status: 422 },
			[searchUrl("carol")]: { body: results([item({ userId: 104 })]) },
		});
		const result = await syncContributorLevels({
			fetch: github.fetch,
			token: "t",
			wait: noWait,
		});
		expect(result).toMatchObject({ checked: 2, skipped: 1 });
		expect(await countsOf(gone)).toEqual({ completedIssues: 4, mergedPrs: 1 });
		expect(await countsOf(carol)).toEqual({ completedIssues: 1, mergedPrs: 0 });
	});

	test("a renamed account is counted under its new login", async () => {
		const olga = await linkedPlayer(113, "olga-old");
		const paul = await linkedPlayer(114, "paul-old");
		await AccountModel.updateMany(
			{ providerId: "github" },
			{ $set: { githubCompletedIssues: 1, githubMergedPrs: 0 } }
		);
		const work = (userId: number) => ({
			body: results([item({ userId }), item({ userId })]),
		});
		const github = fakeGithub({
			"https://api.github.com/user/113": { body: { login: "olga-new" } },
			"https://api.github.com/user/114": { body: { login: "paul-new" } },
			[searchUrl("olga-new")]: work(113),
			[searchUrl("olga-old")]: { body: { message: "x" }, status: 422 },
			[searchUrl("paul-new")]: work(114),
			// Someone else has this login now.
			[searchUrl("paul-old")]: work(999),
		});
		const result = await syncContributorLevels({
			fetch: github.fetch,
			token: "t",
			wait: noWait,
		});
		expect(result).toMatchObject({ changed: 2, checked: 2, skipped: 0 });
		expect(await countsOf(olga)).toEqual({ completedIssues: 2, mergedPrs: 0 });
		expect(await countsOf(paul)).toEqual({ completedIssues: 2, mergedPrs: 0 });
		const rows = await AccountModel.find().sort({ accountId: 1 }).lean();
		expect(rows.map((row) => row.username)).toEqual(["olga-new", "paul-new"]);
	});

	test("a failed or incomplete search writes nothing", async () => {
		const dave = await linkedPlayer(105, "dave");
		await linkedPlayer(106, "erin");
		const github = fakeGithub({
			[searchUrl("dave")]: { body: results([item({ userId: 105 })]) },
			[searchUrl("erin")]: {
				body: { incomplete_results: true, items: [] },
			},
		});
		await expect(
			syncContributorLevels({ fetch: github.fetch, token: "t", wait: noWait })
		).rejects.toBeInstanceOf(GithubApiError);
		expect(await countsOf(dave)).toEqual({
			completedIssues: undefined,
			mergedPrs: undefined,
		});
	});

	test("a server error or an unfinished search is asked again", async () => {
		const judy = await linkedPlayer(111, "judy");
		const answers = [
			() => new Response("Bad Gateway", { status: 502 }),
			() => Response.json({ incomplete_results: true, items: [] }),
			() => Response.json(results([item({ userId: 111 })])),
		];
		const waits: number[] = [];
		const result = await syncContributorLevels({
			fetch: () =>
				Promise.resolve(
					answers.shift()?.() ?? new Response("", { status: 404 })
				),
			token: "t",
			wait: (ms) => {
				waits.push(ms);
				return Promise.resolve();
			},
		});
		expect(result).toMatchObject({ changed: 1, checked: 1 });
		expect(waits.filter((ms) => ms >= 5000)).toEqual([5000, 30_000]);
		expect(await countsOf(judy)).toEqual({ completedIssues: 1, mergedPrs: 0 });
	});

	test("waits out a spent search limit once, then asks again", async () => {
		await linkedPlayer(107, "frank");
		let first = true;
		const waits: number[] = [];
		const fetch: GithubFetch = () => {
			if (first) {
				first = false;
				return Promise.resolve(
					new Response("{}", {
						headers: { "retry-after": "3" },
						status: 403,
					})
				);
			}
			return Promise.resolve(Response.json(results([])));
		};
		const result = await syncContributorLevels({
			fetch,
			token: "t",
			wait: (ms) => {
				waits.push(ms);
				return Promise.resolve();
			},
		});
		expect(result.checked).toBe(1);
		expect(waits.some((ms) => ms >= 3000)).toBe(true);
	});

	test("waits out a burst limit that names no time, longer the second time", async () => {
		await linkedPlayer(108, "grace");
		let refused = 0;
		const waits: number[] = [];
		const fetch: GithubFetch = () => {
			if (refused < 2) {
				refused += 1;
				return Promise.resolve(
					Response.json(
						{ message: "You have exceeded a secondary rate limit." },
						{ headers: { "x-ratelimit-remaining": "21" }, status: 403 }
					)
				);
			}
			return Promise.resolve(Response.json(results([])));
		};
		const result = await syncContributorLevels({
			fetch,
			token: "t",
			wait: (ms) => {
				waits.push(ms);
				return Promise.resolve();
			},
		});
		expect(result.checked).toBe(1);
		expect(waits.filter((ms) => ms >= 60_000)).toEqual([60_000, 120_000]);
	});

	test("a refusal that is no rate limit is not asked again", async () => {
		await linkedPlayer(109, "heidi");
		let calls = 0;
		const fetch: GithubFetch = () => {
			calls += 1;
			return Promise.resolve(
				Response.json({ message: "Forbidden" }, { status: 403 })
			);
		};
		await expect(
			syncContributorLevels({ fetch, token: "t", wait: noWait })
		).rejects.toBeInstanceOf(GithubApiError);
		expect(calls).toBe(1);
	});
});

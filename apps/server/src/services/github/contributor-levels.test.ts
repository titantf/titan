// Contributor levels (#676) against a fake GitHub search API: what counts
// (merged pull requests, issues closed as completed, by the linked GitHub id,
// in titantf), pagination, the dry run, a rerun that changes nothing, a login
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
import { searchUrl, syncContributorLevels } from "./contributor-levels";
import { GithubApiError, type GithubFetch } from "./contributors";

const REPO = "https://api.github.com/repos/titantf/titan";
const PAGE_2 = "https://api.github.com/search/issues?q=x&page=2";

interface Item {
	created?: string;
	id?: number;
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
	...(i.id === undefined ? {} : { id: i.id }),
	...(i.created === undefined ? {} : { created_at: i.created }),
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
	next?: string;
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
		const headers = new Headers({ "content-type": "application/json" });
		if (page.next) {
			headers.set("link", `<${page.next}>; rel="next"`);
		}
		return Promise.resolve(
			new Response(JSON.stringify(page.body ?? {}), {
				headers,
				status: page.status ?? 200,
			})
		);
	};
	return { calls, fetch };
}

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
	test("counts merged pull requests and completed issues, across pages", async () => {
		const alice = await linkedPlayer(101, "alice");
		const github = fakeGithub({
			[searchUrl("alice")]: {
				body: {
					incomplete_results: false,
					items: [
						item({ merged: true, pr: true }),
						item({ merged: true, pr: true }),
						item({ merged: false, pr: true }), // closed unmerged
						item({}),
						item({ reason: null }), // closed before reasons existed
						item({ reason: "not_planned" }),
						item({ reason: "duplicate" }),
						item({ labels: ["Duplicate"] }),
						item({ labels: ["wontfix"], merged: true, pr: true }),
						item({ userId: 999 }), // a login taken over by someone else
						item({ userType: "Bot" }),
						item({ repo: "https://api.github.com/repos/other/titan" }),
					],
				},
				next: PAGE_2,
			},
			[PAGE_2]: {
				body: { incomplete_results: false, items: [item({})] },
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
		expect(github.calls).toEqual([searchUrl("alice"), PAGE_2]);
		expect(new URL(github.calls[0] ?? "").searchParams.get("q")).toContain(
			"org:titantf is:public is:closed author:alice"
		);
	});

	test("an account past GitHub's 1000 results is counted to the end", async () => {
		const ivan = await linkedPlayer(110, "ivan");
		const meet = "2026-12-20T10:00:00Z";
		const page = (n: number) =>
			`https://api.github.com/search/issues?q=ivan&page=${n}`;
		// Ten pages of 100, the last item opened in the second `meet`.
		const pages: Record<string, FakePage> = {};
		for (let n = 1; n <= 10; n += 1) {
			pages[n === 1 ? searchUrl("ivan") : page(n)] = {
				body: {
					incomplete_results: false,
					items: Array.from({ length: 100 }, (_, i) =>
						item({
							created: n === 10 && i === 99 ? meet : "2026-12-01T00:00:00Z",
							id: n * 1000 + i,
							userId: 110,
						})
					),
					total_count: 1003,
				},
				next: n < 10 ? page(n + 1) : undefined,
			};
		}
		// The second query starts in that second, so it repeats that item.
		pages[searchUrl("ivan", meet)] = {
			body: {
				incomplete_results: false,
				items: [
					item({ created: meet, id: 10_099, userId: 110 }),
					item({ created: meet, id: 20_001, userId: 110 }),
					item({ created: meet, id: 20_002, userId: 110 }),
					item({
						created: "2026-12-21T00:00:00Z",
						id: 20_003,
						merged: true,
						pr: true,
						userId: 110,
					}),
				],
				total_count: 4,
			},
		};
		const github = fakeGithub(pages);
		await syncContributorLevels({
			fetch: github.fetch,
			token: "t",
			wait: noWait,
		});
		expect(await countsOf(ivan)).toEqual({
			completedIssues: 1002,
			mergedPrs: 1,
		});
		expect(github.calls).toHaveLength(11);
		expect(github.calls.at(-1)).toBe(searchUrl("ivan", meet));
	});

	test("a dry run writes nothing; a rerun writes the same numbers", async () => {
		const bob = await linkedPlayer(102, "bob");
		const github = fakeGithub({
			[searchUrl("bob")]: {
				body: {
					incomplete_results: false,
					items: [item({ merged: true, pr: true, userId: 102 })],
				},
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
			[searchUrl("carol")]: {
				body: { incomplete_results: false, items: [item({ userId: 104 })] },
			},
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

	test("a failed or incomplete search writes nothing", async () => {
		const dave = await linkedPlayer(105, "dave");
		await linkedPlayer(106, "erin");
		const github = fakeGithub({
			[searchUrl("dave")]: {
				body: { incomplete_results: false, items: [item({ userId: 105 })] },
			},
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
			() =>
				Response.json({
					incomplete_results: false,
					items: [item({ userId: 111 })],
				}),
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
			return Promise.resolve(
				Response.json({ incomplete_results: false, items: [] })
			);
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
			return Promise.resolve(
				Response.json({ incomplete_results: false, items: [] })
			);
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

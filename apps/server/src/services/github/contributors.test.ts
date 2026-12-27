// The Contributor sync against a fake GitHub API: matching by GitHub user
// id, forks left out, pagination, ETag revalidation, the cache after a link,
// badges taken away, and a failed request that changes nothing.
//   cd apps/server && bun test src/services/github/contributors.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	AccountModel,
	GithubApiCacheModel,
	mongoose,
	UserModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
	SERVER_TEST_SCOPE,
	testDatabaseName,
} from "../../testing/db";
import { gameTitleOf, NO_GAME_TITLE } from "../titles/game-tag";
import {
	GithubApiError,
	type GithubFetch,
	PAGES_MAX_AGE_MS,
	syncContributors,
} from "./contributors";

const API = "https://api.github.com";
const REPOS = `${API}/orgs/titantf/repos?type=public&per_page=100`;
const REPOS_2 = `${API}/organizations/9/repos?type=public&per_page=100&page=2`;
const contributors = (name: string) =>
	`${API}/repos/titantf/${name}/contributors?per_page=100`;
const HYPE_2 = `${API}/repositories/7/contributors?per_page=100&page=2`;

interface FakePage {
	body?: unknown;
	etag?: string;
	next?: string;
	status?: number;
}

const repo = (name: string, fork = false) => ({
	fork,
	full_name: `titantf/${name}`,
	name,
	private: false,
});
const person = (id: number, login: string, commits: number) => ({
	contributions: commits,
	id,
	login,
	type: "User",
});

/** The organisation as the tests start it: two repos per page, a fork, an empty repo. */
function organisation(): Record<string, FakePage> {
	return {
		[REPOS]: {
			body: [repo("hype"), repo("titantf-ufw", true)],
			etag: '"repos-1"',
			next: REPOS_2,
		},
		[REPOS_2]: { body: [repo("titan"), repo("Empty")], etag: '"repos-2"' },
		[contributors("hype")]: {
			body: [person(101, "alice", 12), person(102, "bob", 1)],
			etag: '"hype-1"',
			next: HYPE_2,
		},
		[HYPE_2]: { body: [person(103, "carol", 2)], etag: '"hype-2"' },
		[contributors("titan")]: {
			body: [person(101, "alice", 3)],
			etag: '"titan-1"',
		},
		// Empty repository: 204 No Content.
		[contributors("Empty")]: { status: 204 },
		// The fork: never asked for.
		[contributors("titantf-ufw")]: { body: [person(104, "dave", 50)] },
	};
}

function fakeGithub(pages: Record<string, FakePage>) {
	const calls: { headers: Record<string, string>; url: string }[] = [];
	const fetch: GithubFetch = (url, init) => {
		calls.push({ headers: init.headers, url });
		const page = pages[url];
		if (!page) {
			return Promise.resolve(new Response("Not Found", { status: 404 }));
		}
		const headers = new Headers({ "content-type": "application/json" });
		if (page.etag) {
			headers.set("etag", page.etag);
			if (init.headers["if-none-match"] === page.etag) {
				return Promise.resolve(new Response(null, { headers, status: 304 }));
			}
		}
		if (page.next) {
			headers.set("link", `<${page.next}>; rel="next", <${url}>; rel="last"`);
		}
		const status = page.status ?? 200;
		return Promise.resolve(
			new Response(status === 204 ? null : JSON.stringify(page.body), {
				headers,
				status,
			})
		);
	};
	return { calls, fetch };
}

/** Notes the waits instead of waiting. */
const noting = (waits: number[]) => (ms: number) => {
	waits.push(ms);
	return Promise.resolve();
};

let seq = 0;
async function linkedPlayer(githubId: number, username = "old-login") {
	seq += 1;
	const steamId = `7656119${String(8_100_000_000 + seq).padStart(10, "0")}`;
	const user = await UserModel.create({
		email: `${steamId}@steam.invalid`,
		name: `gh-${seq}`,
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
	return { id: String(user._id), steamId };
}

/** Stored repos as plain objects (no subdocument ids). */
const plain = (
	rows: readonly { commits: number; repo: string }[] | null | undefined
): { commits: number; repo: string }[] | undefined =>
	rows?.map((r) => ({ commits: r.commits, repo: r.repo }));

const githubRow = (userId: string) =>
	AccountModel.findOne({
		providerId: "github",
		userId: new mongoose.Types.ObjectId(userId),
	}).lean();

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
	await Promise.all([
		AccountModel.deleteMany({}),
		GithubApiCacheModel.deleteMany({}),
		UserModel.deleteMany({}),
	]);
});

afterAll(async () => {
	if (mongoose.connection.name === testDatabaseName(SERVER_TEST_SCOPE)) {
		await clearTestDatabase();
	}
	await mongoose.disconnect();
});

describe("syncContributors", () => {
	test("matches linked accounts by GitHub id across pages, leaves forks out", async () => {
		const alice = await linkedPlayer(101);
		const carol = await linkedPlayer(103, "carol");
		const dave = await linkedPlayer(104, "dave");
		const erin = await linkedPlayer(105, "erin");
		const github = fakeGithub(organisation());
		const now = new Date("2026-12-14T06:17:00Z");

		const result = await syncContributors({ fetch: github.fetch, now });

		expect(result).toEqual({ changed: 2, checked: 4, contributors: 2 });
		const a = await githubRow(alice.id);
		expect(plain(a?.contributions)).toEqual([
			{ commits: 12, repo: "titantf/hype" },
			{ commits: 3, repo: "titantf/titan" },
		]);
		// The login comes with the contributor list (a renamed account follows).
		expect(a?.username).toBe("alice");
		expect(a?.contributionsSyncedAt?.toISOString()).toBe(now.toISOString());
		expect(plain((await githubRow(carol.id))?.contributions)).toEqual([
			{ commits: 2, repo: "titantf/hype" },
		]);
		// Commits to the fork are upstream's, not titan.tf's.
		expect(plain((await githubRow(dave.id))?.contributions)).toEqual([]);
		expect(plain((await githubRow(erin.id))?.contributions)).toEqual([]);
		expect(github.calls.map((c) => c.url)).not.toContain(
			contributors("titantf-ufw")
		);
		// Unauthenticated without GITHUB_SYNC_TOKEN, identified as titan.tf.
		expect(github.calls[0]?.headers.authorization).toBeUndefined();
		expect(github.calls[0]?.headers["user-agent"]).toBe("titan.tf");

		// No chat tag in game until the Contributor title is worn (#945).
		expect(await gameTitleOf(alice.id, now)).toEqual(NO_GAME_TITLE);
		expect(await gameTitleOf(erin.id, now)).toEqual(NO_GAME_TITLE);
	});

	test("asks again with If-None-Match and reuses the stored page on 304", async () => {
		const alice = await linkedPlayer(101);
		const github = fakeGithub(organisation());
		await syncContributors({ fetch: github.fetch });
		github.calls.length = 0;

		const again = await syncContributors({
			fetch: github.fetch,
			token: "test-token",
		});

		expect(again).toEqual({ changed: 0, checked: 1, contributors: 1 });
		const first = github.calls.find((c) => c.url === REPOS);
		expect(first?.headers["if-none-match"]).toBe('"repos-1"');
		expect(first?.headers.authorization).toBe("Bearer test-token");
		expect((await githubRow(alice.id))?.contributions).toHaveLength(2);
	});

	test("removed commits take the badge away on the next sync", async () => {
		const alice = await linkedPlayer(101);
		const pages = organisation();
		const github = fakeGithub(pages);
		await syncContributors({ fetch: github.fetch });

		pages[contributors("hype")] = {
			body: [person(102, "bob", 1)],
			etag: '"hype-2b"',
		};
		await syncContributors({ fetch: github.fetch });
		expect(plain((await githubRow(alice.id))?.contributions)).toEqual([
			{ commits: 3, repo: "titantf/titan" },
		]);

		pages[contributors("titan")] = { body: [], etag: '"titan-2"' };
		const result = await syncContributors({ fetch: github.fetch });
		expect(result.changed).toBe(1);
		expect(plain((await githubRow(alice.id))?.contributions)).toEqual([]);
	});

	test("a failed request stops the sync before any badge changes", async () => {
		const alice = await linkedPlayer(101);
		const pages = organisation();
		const github = fakeGithub(pages);
		await syncContributors({ fetch: github.fetch });

		pages[contributors("hype")] = { body: [], etag: '"hype-3"' };
		pages[contributors("titan")] = { status: 500 };
		const waits: number[] = [];
		await expect(
			syncContributors({ fetch: github.fetch, wait: noting(waits) })
		).rejects.toThrow(GithubApiError);
		expect(waits).toEqual([5000, 30_000]);
		expect((await githubRow(alice.id))?.contributions).toHaveLength(2);
	});

	test("a short fault is asked again and the sync goes on", async () => {
		const alice = await linkedPlayer(101);
		const github = fakeGithub(organisation());
		const faults: (() => Promise<Response>)[] = [
			() => Promise.resolve(new Response("Bad Gateway", { status: 502 })),
			() => Promise.reject(new TypeError("fetch failed")),
		];
		const waits: number[] = [];
		const result = await syncContributors({
			fetch: (url, init) =>
				(url === contributors("titan") ? faults.shift()?.() : undefined) ??
				github.fetch(url, init),
			wait: noting(waits),
		});
		expect(result).toEqual({ changed: 1, checked: 1, contributors: 1 });
		expect(waits).toEqual([5000, 30_000]);
		expect((await githubRow(alice.id))?.contributions).toHaveLength(2);
	});

	test("a spent hourly limit ends the run at once and says so", async () => {
		await linkedPlayer(101);
		const waits: number[] = [];
		const reset = Math.floor(Date.now() / 1000) + 45 * 60;
		await expect(
			syncContributors({
				fetch: () =>
					Promise.resolve(
						new Response("{}", {
							headers: {
								"x-ratelimit-remaining": "0",
								"x-ratelimit-reset": String(reset),
							},
							status: 403,
						})
					),
				wait: noting(waits),
			})
		).rejects.toThrow("rate limit reached");
		expect(waits).toEqual([]);
	});

	test("a run that starts over asks only for the pages it did not get", async () => {
		await linkedPlayer(101);
		const pages = organisation();
		const github = fakeGithub(pages);
		const stop = new AbortController();
		const start = new Date("2026-12-27T00:17:24Z");
		// A release stops the run at its last repository.
		await expect(
			syncContributors({
				fetch: (url, init) => {
					if (url === contributors("Empty")) {
						stop.abort();
						return Promise.reject(new Error("cut off"));
					}
					return github.fetch(url, init);
				},
				maxAgeMs: PAGES_MAX_AGE_MS,
				now: start,
				signal: stop.signal,
			})
		).rejects.toThrow("cut off");
		expect(github.calls).toHaveLength(5);
		github.calls.length = 0;

		const result = await syncContributors({
			fetch: github.fetch,
			maxAgeMs: PAGES_MAX_AGE_MS,
			now: new Date(start.getTime() + 126_000),
		});
		expect(result).toEqual({ changed: 1, checked: 1, contributors: 1 });
		expect(github.calls.map((c) => c.url)).toEqual([contributors("Empty")]);

		// The next scheduled run asks for all of them again.
		github.calls.length = 0;
		await syncContributors({
			fetch: github.fetch,
			maxAgeMs: PAGES_MAX_AGE_MS,
			now: new Date(start.getTime() + 6 * 60 * 60_000),
		});
		expect(github.calls).toHaveLength(6);
	});

	test("the sync after a link checks only that player and reuses fresh pages", async () => {
		const alice = await linkedPlayer(101);
		const github = fakeGithub(organisation());
		await syncContributors({ fetch: github.fetch });
		const carol = await linkedPlayer(103);
		const bob = await linkedPlayer(102);
		github.calls.length = 0;

		const result = await syncContributors({
			fetch: github.fetch,
			maxAgeMs: 60 * 60_000,
			userIds: [carol.id],
		});

		expect(result).toEqual({ changed: 1, checked: 1, contributors: 1 });
		expect(github.calls).toHaveLength(0);
		expect(plain((await githubRow(carol.id))?.contributions)).toEqual([
			{ commits: 2, repo: "titantf/hype" },
		]);
		// Not part of this run.
		expect((await githubRow(bob.id))?.contributions).toBeUndefined();
		expect((await githubRow(alice.id))?.contributions).toHaveLength(2);
	});

	test("no linked GitHub accounts: no requests at all", async () => {
		const github = fakeGithub(organisation());
		expect(await syncContributors({ fetch: github.fetch })).toEqual({
			changed: 0,
			checked: 0,
			contributors: 0,
		});
		expect(github.calls).toHaveLength(0);
	});
});

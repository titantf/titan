// The GitHub webhook (/api/github/webhook) through the real app: the
// signature gate, replays, what counts as a contribution, and the hold that
// keeps a fresh badge through a sync that cannot see the merge yet.
//   cd apps/server && bun test src/routes/github.routes.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { randomUUID } from "node:crypto";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";
import { GITHUB_TEST_SECRET as SECRET } from "../testing/shared-settings";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GITHUB_WEBHOOK_SECRET = SECRET;

const { AccountModel, GithubWebhookDeliveryModel, mongoose, UserModel } =
	await import("@hype/db");
const { createApp } = await import("../app");
const { ENV } = await import("../env.server");
const { syncContributors } = await import("../services/github/contributors");
const { signGithubBody, usableWebhookSecret } = await import(
	"../services/github/webhook"
);

const app = createApp();
const PATH = "/api/github/webhook";
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const ALICE = 9101;

interface SendOptions {
	delivery?: string;
	event?: string;
	headers?: Record<string, string>;
	/** null = no signature header. Default: the valid one for the body. */
	signature?: string | null;
}

function send(body: unknown, options: SendOptions = {}) {
	const raw = typeof body === "string" ? body : JSON.stringify(body);
	const signature =
		options.signature === undefined
			? signGithubBody(SECRET, raw)
			: options.signature;
	return app.request(PATH, {
		body: raw,
		headers: {
			"content-type": "application/json",
			"x-github-delivery": options.delivery ?? randomUUID(),
			"x-github-event": options.event ?? "pull_request",
			...(signature === null ? {} : { "x-hub-signature-256": signature }),
			...options.headers,
		},
		method: "POST",
	});
}

const statusOf = async (res: Response) =>
	((await res.json()) as { status?: string }).status;

interface MergeOptions {
	action?: string;
	base?: string;
	fork?: boolean;
	merged?: boolean;
	mergedAt?: Date;
	number?: number;
	owner?: string;
	private?: boolean;
	repo?: string;
	userId?: number;
}

let prSeq = 0;
function merge(options: MergeOptions = {}) {
	prSeq += 1;
	const merged = options.merged ?? true;
	return {
		action: options.action ?? "closed",
		number: options.number ?? prSeq,
		pull_request: {
			base: { ref: options.base ?? "main" },
			merged,
			merged_at: merged ? (options.mergedAt ?? new Date()).toISOString() : null,
			user: { id: options.userId ?? ALICE, login: "alice" },
		},
		repository: {
			default_branch: "main",
			fork: options.fork ?? false,
			full_name: `${options.owner ?? "titantf"}/${options.repo ?? "titan"}`,
			name: options.repo ?? "titan",
			owner: { login: options.owner ?? "titantf" },
			private: options.private ?? false,
		},
	};
}

let seq = 0;
async function linkedPlayer(githubId: number) {
	seq += 1;
	const steamId = `7656119${String(8_200_000_000 + seq).padStart(10, "0")}`;
	const user = await UserModel.create({
		email: `${steamId}@steam.invalid`,
		name: `hook-${seq}`,
		steamId,
	});
	const now = new Date();
	await AccountModel.collection.insertOne({
		accountId: String(githubId),
		createdAt: now,
		providerId: "github",
		updatedAt: now,
		userId: user._id,
		username: "alice",
	});
	return user;
}

const githubRow = (githubId: number) =>
	AccountModel.findOne({
		accountId: String(githubId),
		providerId: "github",
	}).lean();
const reposOf = async (githubId: number) =>
	((await githubRow(githubId))?.contributions ?? []).map((row) => ({
		commits: row.commits,
		repo: row.repo,
	}));

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await Promise.all([
		AccountModel.deleteMany({ providerId: "github" }),
		GithubWebhookDeliveryModel.deleteMany({}),
	]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("signature gate", () => {
	test("no signature, a wrong one and a malformed one are refused, and nothing is written", async () => {
		await linkedPlayer(ALICE);
		const body = JSON.stringify(merge());
		const wrongKey = signGithubBody(`${SECRET}x`, body);
		for (const signature of [
			null,
			"",
			wrongKey,
			"sha256=",
			`sha1=${wrongKey.slice(7)}`,
			signGithubBody(SECRET, body).toUpperCase(),
			`${signGithubBody(SECRET, body)}00`,
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await send(body, { signature });
			expect(res.status, String(signature)).toBe(401);
		}
		expect(await reposOf(ALICE)).toEqual([]);
		expect(await GithubWebhookDeliveryModel.countDocuments()).toBe(0);
	});

	test("the signature covers the exact bytes: a changed body is refused", async () => {
		await linkedPlayer(ALICE);
		const signed = JSON.stringify(merge({ userId: 1 }));
		const sent = JSON.stringify(merge({ userId: ALICE }));
		const res = await send(sent, { signature: signGithubBody(SECRET, signed) });
		expect(res.status).toBe(401);
		expect(await reposOf(ALICE)).toEqual([]);
	});

	test("a session cookie or a trusted origin is no substitute", async () => {
		const res = await send(merge(), {
			headers: { cookie: "hype.session_token=x", origin: ORIGIN },
			signature: null,
		});
		expect(res.status).toBe(401);
		// With a cookie the origin check still applies (no exemption).
		const crossSite = await send(merge(), {
			headers: {
				cookie: "hype.session_token=x",
				origin: "https://evil.example",
			},
		});
		expect(crossSite.status).toBe(403);
	});

	test("a secret shorter than 32 characters keeps the webhook off", () => {
		expect(usableWebhookSecret(undefined)).toBeNull();
		expect(usableWebhookSecret("")).toBeNull();
		expect(usableWebhookSecret("x".repeat(31))).toBeNull();
		expect(usableWebhookSecret("x".repeat(32))).toBe("x".repeat(32));
	});

	test("delivery headers are required once the signature is good", async () => {
		const bad = await send(merge(), { delivery: "not a guid" });
		expect(bad.status).toBe(400);
		const event = await send(merge(), { event: "Pull Request!" });
		expect(event.status).toBe(400);
	});
});

describe("deliveries", () => {
	test("ping answers pong", async () => {
		const res = await send(
			{ zen: "Keep it logically awesome." },
			{ event: "ping" }
		);
		expect(res.status).toBe(200);
		expect(await statusOf(res)).toBe("pong");
	});

	test("a merged pull request gives its linked author the badge", async () => {
		await linkedPlayer(ALICE);
		const res = await send(merge());
		expect(res.status).toBe(200);
		expect(await statusOf(res)).toBe("recorded");
		expect(await reposOf(ALICE)).toEqual([
			{ commits: 1, repo: "titantf/titan" },
		]);
		const row = await githubRow(ALICE);
		expect(row?.contributionsHeldUntil?.getTime()).toBeGreaterThan(Date.now());
	});

	test("a second merge in the same repository adds no second row", async () => {
		await linkedPlayer(ALICE);
		await send(merge());
		expect(await statusOf(await send(merge()))).toBe("recorded");
		await send(merge({ repo: "docs" }));
		expect(await reposOf(ALICE)).toEqual([
			{ commits: 1, repo: "titantf/titan" },
			{ commits: 1, repo: "titantf/docs" },
		]);
	});

	test("a redelivery (same id) and a replay (same body, new id) are not acted on again", async () => {
		await linkedPlayer(ALICE);
		const body = JSON.stringify(merge());
		const delivery = randomUUID();
		expect(await statusOf(await send(body, { delivery }))).toBe("recorded");
		await AccountModel.updateOne(
			{ accountId: String(ALICE), providerId: "github" },
			{ $set: { contributions: [] } }
		);
		expect(await statusOf(await send(body, { delivery }))).toBe("duplicate");
		expect(await statusOf(await send(body))).toBe("duplicate");
		expect(await reposOf(ALICE)).toEqual([]);
	});

	test("an old merge is refused even with a good signature", async () => {
		await linkedPlayer(ALICE);
		const old = new Date(Date.now() - 8 * 24 * 60 * 60_000);
		expect(await statusOf(await send(merge({ mergedAt: old })))).toBe(
			"ignored"
		);
		expect(await reposOf(ALICE)).toEqual([]);
	});

	test("what does not count: unmerged, other branch, private, fork, another owner, other events", async () => {
		await linkedPlayer(ALICE);
		for (const options of [
			{ merged: false },
			{ action: "opened" },
			{ base: "feature" },
			{ private: true },
			{ fork: true },
			{ owner: "someone-else" },
			{ repo: "../titan" },
		] satisfies MergeOptions[]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await send(merge(options));
			expect(await statusOf(res), JSON.stringify(options)).toBe("ignored");
		}
		const push = await send({ ref: "refs/heads/main" }, { event: "push" });
		expect(await statusOf(push)).toBe("ignored");
		const junk = await send({ action: "closed" });
		expect(await statusOf(junk)).toBe("ignored");
		expect(await reposOf(ALICE)).toEqual([]);
	});

	test("a GitHub account nobody linked gets nothing, and no link is made", async () => {
		const res = await send(merge({ userId: 424_242 }));
		expect(await statusOf(res)).toBe("not_linked");
		expect(await AccountModel.countDocuments({ providerId: "github" })).toBe(0);
	});

	test("a body that is not JSON is a 400", async () => {
		const res = await send("{not json");
		expect(res.status).toBe(400);
	});
});

describe("the hold", () => {
	const API = "https://api.github.com";
	const json = (body: unknown) => Promise.resolve(Response.json(body));
	/** GitHub's lists before they show the merge: one repository, nobody in it. */
	const emptyGithub = (url: string) =>
		url.startsWith(`${API}/orgs/titantf/repos`)
			? json([
					{
						fork: false,
						full_name: "titantf/titan",
						name: "titan",
						private: false,
					},
				])
			: json([]);

	test("a sync that cannot see the merge yet keeps the badge for a day, then takes it", async () => {
		await linkedPlayer(ALICE);
		await send(merge());
		const soon = new Date(Date.now() + 60 * 60_000);
		await syncContributors({ fetch: emptyGithub, now: soon });
		expect(await reposOf(ALICE)).toEqual([
			{ commits: 1, repo: "titantf/titan" },
		]);

		const later = new Date(Date.now() + 25 * 60 * 60_000);
		await syncContributors({ fetch: emptyGithub, now: later });
		expect(await reposOf(ALICE)).toEqual([]);
	});
});

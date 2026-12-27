// IDOR sweep (opt-in, slow): against a database filled by the demo seed, a
// FRESH user (owns nothing, plenty of balance) calls every user-level route
// that takes a resource id, with every seeded document id (sampled per
// collection; tickets/orders also by `number`) and a schema-valid body.
// Every 2xx is a place where a non-owner acted on / read someone else's
// resource; the suite fails on any such hit not listed in ALLOWED (public or
// shared resources: joining, buying, liking, commenting…).
//
//   AUTHZ_IDOR=1 bun test src/authz/idor-sweep.test.ts
//     seeds hype_test_authz_idor (≈70 s), sweeps, drops it.
//   AUTHZ_IDOR_DATABASE_URL=…/hype_test_x  reuse an already seeded database (kept).
//   AUTHZ_IDOR_REPORT=/path/report.json    dump every hit.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";

import { spawnSync, write } from "bun";

import { testDatabaseUrl } from "../testing/db";

const enabled = Boolean(
	process.env.AUTHZ_IDOR || process.env.AUTHZ_IDOR_DATABASE_URL
);
const REUSE = process.env.AUTHZ_IDOR_DATABASE_URL;
const DB_URL = testDatabaseUrl("authz_idor", REUSE);
if (!/\/hype_test[^/?]*/.test(DB_URL)) {
	throw new Error("AUTHZ_IDOR_DATABASE_URL must name a hype_test_* database");
}
// Skipped, it keeps the shared test database: the app connects to the one of the
// first file that loads it, for every file of a shard (testing/shared-process.ts).
if (enabled) {
	process.env.DATABASE_URL = DB_URL;
}
process.env.JOBS_ENABLED = "false";
process.env.PUSH_ENABLED = "false";
process.env.CLIENT_IP_HEADER = "x-real-ip";

if (enabled && !REUSE) {
	const seed = spawnSync(["bun", "src/scripts/seed-demo/index.ts", "--reset"], {
		cwd: join(import.meta.dir, "../.."),
		env: { ...process.env, DATABASE_URL: DB_URL },
		stderr: "inherit",
		stdout: "ignore",
	});
	if (seed.exitCode !== 0) {
		throw new Error("demo seed failed");
	}
}

const { mongoose, ProfileModel, RateLimitModel } = await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
const { makeUser, mintSession, newKey } = await import("./personas");
const { sessionCookie } = await import("../testing/session-users");
const { sample, withIds } = await import("./sample");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const env = { auth, origin: ORIGIN, secret: ENV.BETTER_AUTH_SECRET };
const SKIP_COLLECTIONS = /^(system\.|idempotency|rate|session|seed_)/;
const ID_PARAMS = new Set(["id", "contractId", "number", "round"]);

/**
 * Hits on shared/public resources where any signed-in user may act.
 * Key: `<METHOD> <path>` → reason.
 */
const ALLOWED: Record<string, string> = {
	"GET /api/casino/lottery/{id}/mine":
		"the caller's own tickets in any lottery (empty for others)",
	"GET /api/inventory/collection/available/{id}":
		"catalog item id: the caller's own copies that fit the slot",
	"PUT /api/events/{id}/rsvp": "public event: anyone may RSVP",
	"PUT /api/forum/categories/{id}/watch": "public category: own watch",
	"PUT /api/forum/comments/{id}/like": "public comment: like toggle",
	"PUT /api/forum/threads/{id}/notify-level": "public thread: own level",
	"PUT /api/forum/threads/{id}/subscription": "public thread: own subscription",
	"PUT /api/servers/{id}/favorite": "public server: own favourite",
	"PUT /api/social/comments/{id}/like": "public comment: like toggle",
	"PUT /api/social/posts/{id}/like": "public post: like toggle",
	"PUT /api/social/posts/{id}/subscription": "public post: own subscription",
	"PUT /api/workshop/collections/{id}/favourite":
		"public or unlisted collection: own favourite",
	"PUT /api/workshop/submissions/{id}/favourite":
		"public submission: own favourite",
	"PUT /api/workshop/submissions/{id}/vote": "public submission: own vote",
	"POST /api/casino/giveaways/{id}/join": "open giveaway: anyone may join",
	"POST /api/casino/lottery/{id}/tickets":
		"open lottery: anyone may buy tickets",
	"POST /api/challenges/sets/{id}/accept":
		"published challenge set: own acceptance",
	"POST /api/challenges/sets/{id}/disable": "own acceptance of a set",
	"POST /api/challenges/sets/{id}/unlock":
		"published challenge set: own purchase",
	"POST /api/chat/emotes/{id}/favourite": "public emote: own favourite",
	"DELETE /api/chat/emotes/{id}/favourite": "public emote: own favourite",
	"POST /api/events/{id}/view":
		"view counter (always 200, counted only for real events)",
	"POST /api/forum/comments/{id}/like": "public comment: like (legacy toggle)",
	"POST /api/forum/threads/{id}/comments": "public thread: reply",
	"POST /api/forum/threads/{id}/subscription":
		"public thread: own subscription (legacy toggle)",
	"POST /api/forum/threads/{id}/view": "view counter",
	"POST /api/market/auctions/{id}/bids": "public auction: anyone may bid",
	"POST /api/market/listings/{id}/buy": "public listing: anyone may buy",
	"POST /api/market/mysteryboxes/{id}/buy": "public bundle: anyone may buy",
	"POST /api/social/blog/{id}/view": "view counter",
	"POST /api/social/pages/{type}/{id}/comments": "public page: comment",
	"POST /api/social/patches/{number}/view": "view counter",
	"POST /api/social/posts/{id}/comments": "public post: comment",
	"POST /api/social/posts/{id}/poll/vote": "public post: own vote",
	"POST /api/workshop/submissions/{id}/rating": "public submission: own rating",
	"POST /api/workshop/votes/{id}/ballots": "public vote: own ballot",
	"POST /api/workshop/votes/{id}/bets": "public vote: own bet",
};

interface Hit {
	collection: string;
	id: string;
	method: string;
	path: string;
	snippet: string;
	status: number;
}

interface Op {
	body?: Record<string, unknown>;
	method: string;
	params: string[];
	path: string;
	role: string;
}

let cookie = "";
let attackerId = "";
let ops: Op[] = [];
const candidates: { collection: string; id: string; number?: string }[] = [];
const hits: Hit[] = [];
/** Per route: response codes seen (status:code → count), for triage. */
const codes: Record<string, Record<string, number>> = {};
const details: Record<string, string> = {};
let ip = 0;

beforeAll(async () => {
	if (!enabled) {
		return;
	}
	const attacker = await makeUser(env, "user", "authz-attacker");
	attackerId = attacker.id;
	await ProfileModel.updateOne(
		{ userId: attacker.id },
		{
			$set: {
				credits: 10_000_000,
				gems: 1_000_000,
				luckycoins: 100_000,
				score: 5_000_000,
				tokens: 10_000,
			},
		}
	);
	cookie = sessionCookie(await mintSession(env, attacker.id), env.secret);

	const { db } = mongoose.connection;
	if (!db) {
		throw new Error("no db");
	}
	for (const c of await db.collections()) {
		if (SKIP_COLLECTIONS.test(c.collectionName)) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: probes run sequentially (session refresh, rate limits, ordering)
		const docs = await c.find({}).limit(3).toArray();
		for (const d of docs) {
			candidates.push({
				collection: c.collectionName,
				id: String(d._id),
				number: typeof d.number === "number" ? String(d.number) : undefined,
			});
		}
	}

	const spec = (await (await app.request("/api/openapi.json")).json()) as {
		paths: Record<string, Record<string, Record<string, unknown>>>;
	};
	for (const [path, methods] of Object.entries(spec.paths)) {
		const params = [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? "");
		if (!params.some((p) => ID_PARAMS.has(p))) {
			continue;
		}
		for (const [method, op] of Object.entries(methods)) {
			const role = (op["x-required-role"] as string | undefined) ?? "-";
			if (!(role === "user" || (role === "-" && method !== "get"))) {
				continue;
			}
			const content = (
				op.requestBody as
					| { content?: Record<string, { schema?: Record<string, unknown> }> }
					| undefined
			)?.content;
			const schema = content?.["application/json"]?.schema;
			ops.push({
				body: schema ? (sample(schema) as Record<string, unknown>) : undefined,
				method: method.toUpperCase(),
				params,
				path,
				role,
			});
		}
	}
	// Reads first, destructive verbs last.
	const order = ["GET", "PUT", "PATCH", "POST", "DELETE"];
	ops = ops.sort((a, b) => order.indexOf(a.method) - order.indexOf(b.method));
}, 300_000);

afterAll(async () => {
	// The sweep's own (hype_test_*) database goes, one passed in to reuse stays.
	if (enabled && process.env.AUTHZ_IDOR_REPORT) {
		await write(
			process.env.AUTHZ_IDOR_REPORT,
			JSON.stringify({ attackerId, codes, details, hits }, null, 1)
		);
	}
	if (enabled && !REUSE) {
		// Let the background index builds finish first, or they recreate it.
		await Promise.all(
			Object.values(mongoose.models).map((m) => m.init().catch(() => null))
		);
		await mongoose.connection.dropDatabase();
	}
	await mongoose.disconnect();
});

describe.skipIf(!enabled)("IDOR sweep", () => {
	test("a non-owner cannot act on or read other users' resources", async () => {
		for (const op of ops) {
			for (const cand of candidates) {
				const value = (name: string) => {
					if (name === "number" || name === "round") {
						return cand.number;
					}
					return ID_PARAMS.has(name) ? cand.id : undefined;
				};
				if (op.params.some((p) => ID_PARAMS.has(p) && !value(p))) {
					continue;
				}
				const url = op.path.replace(
					/\{(\w+)\}/g,
					(_m, name: string) => value(name) ?? "1"
				);
				ip += 1;
				// Shared (Mongo) rate limits would mask the handler after a few
				// probes of one route; per-IP memory limits rotate with x-real-ip.
				// biome-ignore lint/performance/noAwaitInLoops: probes run sequentially (session refresh, rate limits, ordering)
				await RateLimitModel.deleteMany({});
				const res = await app.request(url, {
					body:
						op.method === "GET"
							? undefined
							: JSON.stringify(withIds(op.body ?? {}, cand.id)),
					headers: {
						"content-type": "application/json",
						cookie,
						"idempotency-key": newKey(),
						origin: ORIGIN,
						"x-real-ip": `10.55.${Math.floor(ip / 250) % 250}.${ip % 250}`,
					},
					method: op.method,
				});
				const text = await res.text();
				let code = "";
				try {
					code =
						(JSON.parse(text) as { error?: { code?: string } }).error?.code ??
						"";
				} catch {
					code = "";
				}
				const opKey = `${op.method} ${op.path}`;
				codes[opKey] ??= {};
				const bucket = `${res.status}:${code}`;
				codes[opKey][bucket] = (codes[opKey][bucket] ?? 0) + 1;
				if (res.status === 400 && !details[opKey]) {
					details[opKey] = text.slice(0, 400);
				}
				if (res.status >= 200 && res.status < 300) {
					hits.push({
						collection: cand.collection,
						id: cand.id,
						method: op.method,
						path: op.path,
						snippet: text.slice(0, 200),
						status: res.status,
					});
				}
			}
		}
		const unexpected = hits.filter((h) => !ALLOWED[`${h.method} ${h.path}`]);
		expect([
			...new Set(
				unexpected.map((h) => `${h.method} ${h.path} ← ${h.collection}`)
			),
		]).toEqual([]);
	}, 1_800_000);
});

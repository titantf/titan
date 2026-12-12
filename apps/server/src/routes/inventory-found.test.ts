// HTTP tests for the found-items inbox (/api/inventory/found): signed in only,
// own entries only, the website claim is idempotent, and "seen" is rate
// limited.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { clearTestDatabase, SERVER_TEST_DB_URL } from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { FoundEntryModel, mongoose, ProfileModel, StoreItemModel } =
	await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
const { grantItems } = await import("../services/inventory/testing");
const { recordFound } = await import("../services/inventory/found");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface TestUser {
	cookie: string;
	id: string;
	steamId: string;
}

let n = 0;
async function makeUser(): Promise<TestUser> {
	n += 1;
	const steamId = `765611980001${String(10_000 + n)}`;
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `found-${n}`,
			role: "user",
		},
		{ method: "admin" }
	);
	await ProfileModel.create({ name: `found-${n}`, steamId, userId: user.id });
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		steamId,
	};
}

const call = (
	method: string,
	path: string,
	user: TestUser | null,
	body?: unknown
) =>
	app.request(`/api/inventory${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers: {
			...(user ? { cookie: user.cookie } : {}),
			...(body === undefined ? {} : { "content-type": "application/json" }),
			origin: ORIGIN,
		},
		method,
	});

/** One unseen staff grant for `user`; returns the entry id. */
async function foundFor(user: TestUser, name: string): Promise<string> {
	const [item] = await StoreItemModel.create([
		{ name, quality: "Epic", type: "Miscellaneous" },
	]);
	if (!item) {
		throw new Error("create failed");
	}
	const owner = {
		steamId: user.steamId,
		userId: new mongoose.Types.ObjectId(user.id),
	};
	const [row] = await grantItems(owner, item._id, 1);
	await recordFound({
		method: "staff",
		recipients: [
			{ ...owner, refs: [{ id: String(row), itemId: item._id, kind: "item" }] },
		],
	});
	const entry = await FoundEntryModel.findOne({ "ref.id": String(row) }).lean();
	return String(entry?._id);
}

let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
	alice = await makeUser();
	bob = await makeUser();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("found-items inbox routes", () => {
	test("signed out callers are refused", async () => {
		expect((await call("GET", "/found", null)).status).toBe(401);
		expect(
			(await call("POST", "/found/seen", null, { ids: ["a"] })).status
		).toBe(401);
	});

	test("lists only the caller's unseen items, and seen marks only their own", async () => {
		const mine = await foundFor(alice, "Alice Hat");
		const theirs = await foundFor(bob, "Bob Hat");
		const list = await call("GET", "/found", alice);
		expect(list.status).toBe(200);
		const body = (await list.json()) as {
			items: { id: string; name: string }[];
		};
		expect(body.items.map((i) => i.id)).toEqual([mine]);
		expect(body.items[0]).toMatchObject({ method: "staff", name: "Alice Hat" });

		const seen = await call("POST", "/found/seen", alice, {
			ids: [mine, theirs],
		});
		expect(seen.status).toBe(200);
		expect(await seen.json()).toEqual({ ids: [mine], seen: 1 });
		// Repeating it changes nothing; Bob's entry is untouched.
		const again = await call("POST", "/found/seen", alice, { ids: [mine] });
		expect(await again.json()).toEqual({ ids: [], seen: 0 });
		const bobs = (await (await call("GET", "/found", bob)).json()) as {
			items: { id: string }[];
		};
		expect(bobs.items.map((i) => i.id)).toEqual([theirs]);
		const entry = await FoundEntryModel.findById(mine).lean();
		expect(entry?.seenOn).toBe("web");
	});

	test("rejects malformed ids and too many ids", async () => {
		const bad = await call("POST", "/found/seen", alice, { ids: ["$where"] });
		expect(bad.status).toBe(400);
		// Look-alike letters (long s, Kelvin sign) must not pass as s or k.
		for (const id of ["derived:item:\u017f", "derived:item:\u212a"]) {
			// biome-ignore lint/performance/noAwaitInLoops: two calls, order does not matter
			const res = await call("POST", "/found/seen", alice, { ids: [id] });
			expect(res.status).toBe(400);
		}
		const many = Array.from({ length: 51 }, () => "a".repeat(24));
		expect(
			(await call("POST", "/found/seen", alice, { ids: many })).status
		).toBe(400);
	});

	test("seen is rate limited", async () => {
		const id = new mongoose.Types.ObjectId().toHexString();
		const statuses: number[] = [];
		for (let i = 0; i < 32; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the limit counts calls in order
			const res = await call("POST", "/found/seen", bob, { ids: [id] });
			statuses.push(res.status);
		}
		expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0);
	});
});

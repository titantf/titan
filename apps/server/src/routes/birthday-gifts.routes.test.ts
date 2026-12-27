// HTTP checks of /api/birthday-gifts: sign-in, a whole send and unwrap over
// real sessions, the idempotent replay of a send (one gift, items taken once), the
// send and open rate limits, validation, staff-only routes, and that no
// response carries a year of birth or the contents of a wrapped present.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { createHmac, randomUUID } from "node:crypto";

import { BIRTHDAY_GIFTABLE_MAX } from "@hype/contracts/birthday-gifts";
import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	BanModel,
	BirthdayGiftModel,
	FollowModel,
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../app");
const { ENV } = await import("../env.server");
const { auth } = await import("../services");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const DAY_MS = 86_400_000;

interface User {
	cookie: string;
	id: string;
	steamId: string;
}

let n = 76_561_198_300_000_000n + BigInt(Math.floor(Math.random() * 1e6));

/** A signed-in account with a profile (birthday optional). */
async function makeUser({
	birthdayToday = false,
	role = "user",
}: {
	birthdayToday?: boolean;
	role?: string;
} = {}) {
	n += 1n;
	const steamId = String(n);
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `gifter-${steamId.slice(-5)}`,
			role,
		},
		{ method: "admin" }
	);
	await UserModel.updateOne(
		{ _id: user.id },
		{ $set: { createdAt: new Date("2020-01-01") } }
	);
	const today = new Date();
	await ProfileModel.create({
		avatar: `https://avatars.example/${steamId}.jpg`,
		...(birthdayToday
			? {
					birthday: {
						day: today.getUTCDate(),
						month: today.getUTCMonth() + 1,
						setAt: new Date(today.getTime() - 400 * DAY_MS),
					},
				}
			: {}),
		name: `Gifter ${steamId.slice(-5)}`,
		steamId,
		userId: user.id,
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		steamId,
	} satisfies User;
}

async function befriend(a: User, b: User, days = 10) {
	const createdAt = new Date(Date.now() - days * DAY_MS);
	const ids = [a.id, b.id].map((id) => new mongoose.Types.ObjectId(id));
	await FollowModel.create([
		{ createdAt, followeeId: ids[1], followerId: ids[0] },
		{ createdAt, followeeId: ids[0], followerId: ids[1] },
	]);
}

async function call(
	method: string,
	path: string,
	user: User | null,
	{ body, key }: { body?: unknown; key?: string } = {}
) {
	const headers: Record<string, string> = { origin: ORIGIN };
	if (user) {
		headers.cookie = user.cookie;
	}
	if (method !== "GET") {
		headers["idempotency-key"] = key ?? randomUUID();
	}
	if (body !== undefined) {
		headers["content-type"] = "application/json";
	}
	const res = await app.request(`/api/birthday-gifts${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
	const text = await res.text();
	const json = text ? JSON.parse(text) : null;
	return { headers: res.headers, json, status: res.status, text };
}

/** `count` fresh copies of a catalogue item in `user`'s inventory. */
async function giveItems(user: User, count = 1): Promise<string[]> {
	const item = await StoreItemModel.create({
		function: "",
		name: `Item ${randomUUID().slice(0, 6)}`,
		price: 1000,
		quality: "Rare",
		type: "Trail",
	});
	const rows = await InventoryItemModel.insertMany(
		Array.from({ length: count }, () => ({
			itemId: item._id,
			steamId: user.steamId,
			userId: user.id,
		}))
	);
	return rows.map((r) => String(r._id));
}

const itemGift = (to: User, items: string[]) => ({
	items,
	note: "Many happy returns",
	to: to.steamId,
	wrap: "party",
});

const heldBy = async (user: User) =>
	(await InventoryItemModel.find({ userId: user.id }, { _id: 1 }).lean())
		.map((r) => String(r._id))
		.sort();

beforeAll(async () => {
	await mongoose.connection.asPromise();
}, 60_000);
beforeEach(async () => {
	await clearTestDatabase();
});
afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("/api/birthday-gifts", () => {
	test("every route needs a session; staff routes need a mod", async () => {
		for (const [method, path] of [
			["GET", "/friends"],
			["GET", "/giftable"],
			["GET", "/received"],
			["GET", "/sent"],
			["POST", ""],
			["POST", `/${"a".repeat(24)}/open`],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			expect((await call(method, path, null)).status).toBe(401);
		}
		const player = await makeUser();
		expect((await call("GET", "/admin/gifts", player)).status).toBe(403);
	});

	test("send, list, unwrap: friends see day and month only, never a year", async () => {
		const kid = await makeUser({ birthdayToday: true });
		const pal = await makeUser();
		await befriend(kid, pal);
		const ids = await giveItems(pal, 2);
		const friends = await call("GET", "/friends", pal);
		expect(friends.status).toBe(200);
		expect(friends.json.items).toHaveLength(1);
		expect(friends.json.items[0]).toMatchObject({
			birthdayToday: true,
			canSend: true,
			sent: false,
			steamId: kid.steamId,
		});
		const sent = await call("POST", "", pal, { body: itemGift(kid, ids) });
		expect(sent.status).toBe(201);
		expect(sent.json.gift.state).toBe("wrapped");
		expect(await heldBy(pal)).toEqual([]);
		const after = await call("GET", "/friends", pal);
		expect(after.json.items[0]).toMatchObject({ canSend: false, sent: true });
		const received = await call("GET", "/received", kid);
		expect(received.json.items[0].contents).toBeNull();
		const opened = await call("POST", `/${sent.json.gift.id}/open`, kid);
		expect(opened.status).toBe(200);
		expect(
			opened.json.gift.contents.items.map((i: { id: string }) => i.id).sort()
		).toEqual([...ids].sort());
		expect(await heldBy(kid)).toEqual([...ids].sort());
		const mine = await call("GET", "/sent", pal);
		expect(mine.json.items[0].state).toBe("opened");
		const bodies = [
			friends.text,
			after.text,
			sent.text,
			received.text,
			opened.text,
			mine.text,
		].join("\n");
		expect(bodies).not.toContain("year");
		expect(bodies).not.toContain("birthdayYear");
		expect(bodies).not.toContain("lockedUntil");
		expect(bodies).not.toContain("setAt");
	});

	test("a replayed send makes one gift and takes the items once", async () => {
		const kid = await makeUser({ birthdayToday: true });
		const pal = await makeUser();
		await befriend(kid, pal);
		const ids = await giveItems(pal);
		const key = randomUUID();
		const first = await call("POST", "", pal, {
			body: itemGift(kid, ids),
			key,
		});
		const again = await call("POST", "", pal, {
			body: itemGift(kid, ids),
			key,
		});
		expect(first.status).toBe(201);
		expect(again.status).toBe(201);
		expect(again.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(again.json.gift.id).toBe(first.json.gift.id);
		expect(await BirthdayGiftModel.countDocuments()).toBe(1);
		expect(await heldBy(pal)).toEqual([]);
	});

	test("validation: wrap, items only, steam id, note length", async () => {
		const kid = await makeUser({ birthdayToday: true });
		const pal = await makeUser();
		await befriend(kid, pal);
		const ids = await giveItems(pal);
		const bad = (body: Record<string, unknown>) =>
			call("POST", "", pal, { body: { ...itemGift(kid, ids), ...body } });
		expect((await bad({ wrap: "pine" })).status).toBe(400);
		expect((await bad({ wrap: "frost" })).status).toBe(400);
		expect((await bad({ items: [] })).status).toBe(400);
		expect((await bad({ items: ["not-an-id"] })).status).toBe(400);
		expect((await bad({ to: "123" })).status).toBe(400);
		// Gems or credits are not a gift: no money moves through a present.
		const { items: _items, ...noItems } = itemGift(kid, ids);
		const money = await call("POST", "", pal, {
			body: { ...noItems, amount: 100, currency: "credits" },
		});
		expect(money.status).toBe(400);
		expect(await BirthdayGiftModel.countDocuments()).toBe(0);
		const long = await bad({ note: "x".repeat(200) });
		expect(long.status).toBe(201);
		expect(long.json.gift.note).toHaveLength(140);
	});

	test("the picker's page holds hundreds of copies, up to its limit", async () => {
		const pal = await makeUser();
		const ids = await giveItems(pal, 150);
		const all = await call(
			"GET",
			`/giftable?limit=${BIRTHDAY_GIFTABLE_MAX}`,
			pal
		);
		expect(all.status).toBe(200);
		expect(all.json).toMatchObject({ pages: 1, total: 150 });
		expect(all.json.items.map((i: { id: string }) => i.id).sort()).toEqual(
			[...ids].sort()
		);
		const over = await call(
			"GET",
			`/giftable?limit=${BIRTHDAY_GIFTABLE_MAX + 1}`,
			pal
		);
		expect(over.status).toBe(400);
	});

	test("10 items fit in a gift; 11 → the limit in words, nothing is taken", async () => {
		const kid = await makeUser({ birthdayToday: true });
		const pal = await makeUser();
		await befriend(kid, pal);
		const ids = await giveItems(pal, 11);
		const over = await call("POST", "", pal, { body: itemGift(kid, ids) });
		expect(over.status).toBe(400);
		expect(over.json.error).toMatchObject({
			code: "GIFT_SIZE",
			message: "A gift holds 1 to 10 items.",
		});
		expect(await heldBy(pal)).toHaveLength(11);
		const ok = await call("POST", "", pal, {
			body: itemGift(kid, ids.slice(1)),
		});
		expect(ok.status).toBe(201);
		expect(await heldBy(pal)).toHaveLength(1);
	});

	test("the trade transfer check: a banned friend gets nothing (409)", async () => {
		const kid = await makeUser({ birthdayToday: true });
		const pal = await makeUser();
		await befriend(kid, pal);
		const ids = await giveItems(pal);
		await BanModel.create({
			permanent: true,
			reason: "test",
			steamId: kid.steamId,
		});
		const res = await call("POST", "", pal, { body: itemGift(kid, ids) });
		expect(res.status).toBe(409);
		expect(res.json.error.code).toBe("PARTNER_BANNED");
		expect(await BirthdayGiftModel.countDocuments()).toBe(0);
		expect(await heldBy(pal)).toEqual(ids);
	});

	test("a paper that is not offered is refused and moves nothing; no paper is party", async () => {
		const kid = await makeUser({ birthdayToday: true });
		const pal = await makeUser();
		await befriend(kid, pal);
		const ids = await giveItems(pal);
		// "candy" is a former paper, "glitter" was never one.
		for (const wrap of ["candy", "glitter"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			const res = await call("POST", "", pal, {
				body: { ...itemGift(kid, ids), wrap },
			});
			expect(res.status).toBe(400);
		}
		expect(await BirthdayGiftModel.countDocuments()).toBe(0);
		expect(await heldBy(pal)).toEqual(ids);
		const { wrap: _wrap, ...noWrap } = itemGift(kid, ids);
		const plain = await call("POST", "", pal, { body: noWrap });
		expect(plain.status).toBe(201);
		expect(plain.json.gift.wrap).toBe("party");
		const stored = await BirthdayGiftModel.findById(plain.json.gift.id).lean();
		expect(stored?.wrap).toBe("party");
	});

	test("a stored gift with a former paper reads as the default paper", async () => {
		const kid = await makeUser({ birthdayToday: true });
		const pal = await makeUser();
		await befriend(kid, pal);
		const sent = await call("POST", "", pal, {
			body: { ...itemGift(kid, await giveItems(pal)), wrap: "stripes" },
		});
		expect(sent.json.gift.wrap).toBe("stripes");
		// A row written before the papers changed (no schema validation here).
		await BirthdayGiftModel.collection.updateOne(
			{ _id: new mongoose.Types.ObjectId(sent.json.gift.id) },
			{ $set: { wrap: "candy" } }
		);
		const received = await call("GET", "/received", kid);
		expect(received.status).toBe(200);
		expect(received.json.items[0].wrap).toBe("party");
		const mine = await call("GET", "/sent", pal);
		expect(mine.status).toBe(200);
		expect(mine.json.items[0].wrap).toBe("party");
		const opened = await call("POST", `/${sent.json.gift.id}/open`, kid);
		expect(opened.status).toBe(200);
		expect(opened.json.gift).toMatchObject({ state: "opened", wrap: "party" });
	});

	test("send is limited to 10 an hour, open to 30 a minute", async () => {
		const pal = await makeUser();
		const stranger = await makeUser({ birthdayToday: true });
		const ids = await giveItems(pal);
		const codes: number[] = [];
		for (let i = 0; i < 11; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the limit counts requests in order
			const res = await call("POST", "", pal, {
				body: itemGift(stranger, ids),
			});
			codes.push(res.status);
		}
		expect(codes.slice(0, 10).every((s) => s === 403)).toBe(true);
		expect(codes[10]).toBe(429);
		const opens: number[] = [];
		for (let i = 0; i < 31; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the limit counts requests in order
			opens.push((await call("POST", `/${"b".repeat(24)}/open`, pal)).status);
		}
		expect(opens.slice(0, 30).every((s) => s === 404)).toBe(true);
		expect(opens[30]).toBe(429);
	});
});

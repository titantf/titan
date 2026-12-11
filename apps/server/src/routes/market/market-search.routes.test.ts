// HTTP-level checks of the market list searches: `q` on GET
// /api/market/mysteryboxes (box name, message, seller) and GET
// /api/market/trades (message, the other player), inside their own filters,
// with cursor pagination and regex characters read as plain text.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { MysteryboxModel, mongoose, TradeOfferModel } = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");
const { makeUser, mintSession } = await import("../../authz/personas");
const { sessionCookie } = await import("../../testing/session-users");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const env = { auth, origin: ORIGIN, secret: ENV.BETTER_AUTH_SECRET };

interface Player {
	cookie: string;
	id: string;
	steamId: string;
}

async function player(name: string): Promise<Player> {
	const user = await makeUser(env, "user", name);
	const cookie = sessionCookie(await mintSession(env, user.id), env.secret);
	return { ...user, cookie };
}

interface Page<T> {
	items: T[];
	nextCursor: string | null;
	total?: number;
}

const get = async <T>(path: string, as?: Player) => {
	const res = await app.request(`/api/market${path}`, {
		headers: { origin: ORIGIN, ...(as ? { cookie: as.cookie } : {}) },
	});
	return { body: (await res.json()) as Page<T>, status: res.status };
};

/** Every page of a list, following `nextCursor`. */
async function walk<T>(path: string, as?: Player): Promise<Page<T>[]> {
	const pages: Page<T>[] = [];
	let cursor: string | null = null;
	do {
		const sep = path.includes("?") ? "&" : "?";
		const url: string = cursor
			? `${path}${sep}cursor=${encodeURIComponent(cursor)}`
			: path;
		// biome-ignore lint/performance/noAwaitInLoops: walking pages
		const { body, status } = await get<T>(url, as);
		expect(status).toBe(200);
		pages.push(body);
		cursor = body.nextCursor;
	} while (cursor);
	return pages;
}

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		Object.values(mongoose.models).map((m) => m.createCollection())
	);
	await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("mystery box search", () => {
	interface Box {
		message: string;
		name: string;
		seller: { name: string };
	}
	const names = (pages: Page<Box>[]) =>
		pages.flatMap((p) => p.items.map((b) => b.name));
	let seller: Player;

	beforeAll(async () => {
		seller = await player("Gizmo Crafter");
		const other = await player("Quiet Seller");
		const box = (
			name: string,
			at: number,
			extra: { message?: string; sellerId?: string; status?: string } = {}
		) => ({
			createdAt: minutesAgo(at),
			message: extra.message ?? "",
			name,
			price: 500,
			sellerId: extra.sellerId ?? other.id,
			status: extra.status ?? "active",
		});
		await MysteryboxModel.insertMany([
			box("Summer Hats", 1, { message: "Three unusual hats inside" }),
			box("Winter Crate", 2, { sellerId: seller.id }),
			box("Spooky Hats", 3),
			box("Old Hats", 4, { status: "sold" }),
			box("Crate (a+b)*", 5, { message: "regex.* text" }),
			box("Warm Hats", 6, { status: "cancelled" }),
		]);
	});

	test("without q the list is unchanged and has no total", async () => {
		const [page] = await walk<Box>("/mysteryboxes");
		expect(page?.items.map((b) => b.name)).toEqual([
			"Summer Hats",
			"Winter Crate",
			"Spooky Hats",
			"Crate (a+b)*",
		]);
		expect(page?.total).toBeUndefined();
	});

	test("matches the name, the message and the seller's name or SteamID", async () => {
		expect(names(await walk<Box>("/mysteryboxes?q=HATS"))).toEqual([
			"Summer Hats",
			"Spooky Hats",
		]);
		expect(names(await walk<Box>("/mysteryboxes?q=unusual"))).toEqual([
			"Summer Hats",
		]);
		expect(names(await walk<Box>("/mysteryboxes?q=gizmo%20crate"))).toEqual([
			"Winter Crate",
		]);
		expect(
			names(await walk<Box>(`/mysteryboxes?q=${seller.steamId.slice(-6)}`))
		).toEqual(["Winter Crate"]);
	});

	test("no match gives an empty page with total 0", async () => {
		const [page] = await walk<Box>("/mysteryboxes?q=hats%20zebra");
		expect(page).toEqual({ items: [], nextCursor: null, total: 0 });
	});

	test("searches unsold boxes only (sold and withdrawn boxes stay out)", async () => {
		expect(names(await walk<Box>("/mysteryboxes?q=old"))).toEqual([]);
		expect(names(await walk<Box>("/mysteryboxes?q=warm"))).toEqual([]);
	});

	test("pages with q follow the cursor; the first page counts the matches", async () => {
		const pages = await walk<Box>("/mysteryboxes?q=hats&limit=1");
		expect(names(pages)).toEqual(["Summer Hats", "Spooky Hats"]);
		expect(pages[0]?.total).toBe(2);
		expect(pages[1]?.total).toBeUndefined();
	});

	test("regex characters are plain text", async () => {
		expect(names(await walk<Box>("/mysteryboxes?q=(a%2Bb)*"))).toEqual([
			"Crate (a+b)*",
		]);
		expect(names(await walk<Box>("/mysteryboxes?q=.*"))).toEqual([
			"Crate (a+b)*",
		]);
		expect(names(await walk<Box>("/mysteryboxes?q=%5Bz-a%5D"))).toEqual([]);
	});

	test("a q over 500 characters is refused", async () => {
		const { status } = await get(`/mysteryboxes?q=${"a".repeat(501)}`);
		expect(status).toBe(400);
	});
});

describe("trade offer search", () => {
	interface Offer {
		message: string;
		partner: { user: { name: string } };
		sender: { user: { name: string } };
	}
	const messages = (pages: Page<Offer>[]) =>
		pages.flatMap((p) => p.items.map((o) => o.message));
	let me: Player;
	let alice: Player;

	beforeAll(async () => {
		me = await player("Viewer Vic");
		alice = await player("Alice Sniper");
		const bob = await player("Bob Pyro");
		const offer = (
			message: string,
			at: number,
			from: Player,
			to: Player,
			status = "pending"
		) => ({
			createdAt: minutesAgo(at),
			endedAt: status === "pending" ? null : minutesAgo(at - 1),
			message,
			partnerId: to.id,
			senderId: from.id,
			status,
		});
		await TradeOfferModel.insertMany([
			offer("keys for your hat", 1, alice, me),
			offer("one more hat", 2, alice, me),
			offer("bob wants refined", 3, bob, me),
			offer("my offer to alice", 4, me, alice),
			offer("old deal (a+b)*", 10, alice, me, "accepted"),
			offer("old deal with bob", 11, me, bob, "declined"),
		]);
	});

	test("without q the received box is unchanged", async () => {
		const pages = await walk<Offer>("/trades", me);
		expect(messages(pages)).toEqual([
			"keys for your hat",
			"one more hat",
			"bob wants refined",
		]);
		expect(pages[0]?.total).toBeUndefined();
	});

	test("matches the other player's name or SteamID and the message", async () => {
		expect(messages(await walk<Offer>("/trades?q=ALICE", me))).toEqual([
			"keys for your hat",
			"one more hat",
		]);
		expect(
			messages(await walk<Offer>(`/trades?q=${alice.steamId}`, me))
		).toEqual(["keys for your hat", "one more hat"]);
		expect(messages(await walk<Offer>("/trades?q=refined", me))).toEqual([
			"bob wants refined",
		]);
		expect(messages(await walk<Offer>("/trades?q=sniper%20keys", me))).toEqual([
			"keys for your hat",
		]);
	});

	test("the viewer's own name does not match every offer", async () => {
		const pages = await walk<Offer>("/trades?q=vic", me);
		expect(pages[0]).toEqual({ items: [], nextCursor: null, total: 0 });
	});

	test("searches inside the chosen box", async () => {
		expect(messages(await walk<Offer>("/trades?box=sent&q=alice", me))).toEqual(
			["my offer to alice"]
		);
		expect(
			messages(await walk<Offer>("/trades?box=history&q=bob", me))
		).toEqual(["old deal with bob"]);
		expect(
			messages(await walk<Offer>("/trades?box=history&q=alice", me))
		).toEqual(["old deal (a+b)*"]);
		// Alice's own received box: her partner is the viewer, never herself.
		expect(messages(await walk<Offer>("/trades?q=viewer", alice))).toEqual([
			"my offer to alice",
		]);
	});

	test("pages with q follow the cursor; the first page counts the matches", async () => {
		const pages = await walk<Offer>("/trades?q=hat&limit=1", me);
		expect(messages(pages)).toEqual(["keys for your hat", "one more hat"]);
		expect(pages[0]?.total).toBe(2);
		expect(pages[1]?.total).toBeUndefined();
	});

	test("regex characters are plain text", async () => {
		expect(
			messages(await walk<Offer>("/trades?box=history&q=(a%2Bb)*", me))
		).toEqual(["old deal (a+b)*"]);
		expect(messages(await walk<Offer>("/trades?q=.*", me))).toEqual([]);
	});

	test("still needs a session", async () => {
		const { status } = await get("/trades?q=alice");
		expect(status).toBe(401);
	});
});

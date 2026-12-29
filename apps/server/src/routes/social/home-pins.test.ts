// Staff pins on the home feed (#811) over HTTP: who may pin, where the pins
// show and in which order, the staff log, and the posts that cannot be pinned.

import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";

import {
	SOCIAL_STAFF as BASE,
	makePost,
} from "../../testing/staff-content-fixtures";
import {
	call,
	codeOf,
	db,
	getJson,
	logged,
	newId,
	oid,
	setUpCast,
	type TestUser,
	tearDown,
} from "../../testing/staff-content-harness";

const { BlockModel, DELETED, NewsBotModel, NewsPrefsModel, PostModel } = db;

let admin: TestUser;
let alice: TestUser;
let bob: TestUser;
let mod: TestUser;

beforeAll(async () => {
	({ admin, alice, bob, mod } = await setUpCast());
}, 60_000);

afterAll(tearDown, 60_000);

beforeEach(async () => {
	await PostModel.updateMany(
		{},
		{ $unset: { homePinnedAt: 1, homePinnedById: 1 } }
	);
});

interface Post {
	canModerate: boolean;
	homePinned: boolean;
	id: string;
}
interface Page {
	items: Post[];
	nextCursor: string | null;
	pinned?: Post[];
}

const pin = (user: TestUser | null, id: string, pinned = true) =>
	call("PUT", `${BASE}/posts/${id}/pin`, user, { pinned });

const pinnedIds = async (query: string, user: TestUser | null) =>
	((await getJson<Page>(`/api/social/feed?${query}`, user)).pinned ?? []).map(
		(p) => p.id
	);

describe("who may pin", () => {
	test("signed out 401, a player 403 and nothing changes; mod and admin may", async () => {
		const id = await makePost(alice);
		expect((await pin(null, id)).status).toBe(401);
		expect((await pin(bob, id)).status).toBe(403);
		expect((await pin(alice, id)).status).toBe(403);
		expect((await PostModel.findById(id).lean())?.homePinnedAt).toBeUndefined();

		const res = await pin(mod, id);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ pinned: true });
		const doc = await PostModel.findById(id).lean();
		expect(doc?.homePinnedAt).toBeInstanceOf(Date);
		expect(String(doc?.homePinnedById)).toBe(mod.id);

		expect((await pin(admin, id, false)).status).toBe(200);
		expect((await PostModel.findById(id).lean())?.homePinnedAt).toBeUndefined();
	});

	test("a player's feed says it is pinned but offers no staff rights", async () => {
		const id = await makePost(alice);
		await pin(mod, id);
		const page = await getJson<Page>("/api/social/feed?scope=all", bob);
		expect(
			page.pinned?.map((p) => [p.id, p.homePinned, p.canModerate])
		).toEqual([[id, true, false]]);
	});
});

describe("where pins show", () => {
	test("the post read on its own says it, for everyone (#1575)", async () => {
		const id = await makePost(alice);
		const read = async (user: TestUser | null) =>
			(await getJson<{ post: Post }>(`/api/social/posts/${id}`, user)).post;
		for (const pinned of [true, false]) {
			// biome-ignore lint/performance/noAwaitInLoops: pinned, then not
			expect((await pin(mod, id, pinned)).status).toBe(200);
			for (const user of [null, bob, mod]) {
				// biome-ignore lint/performance/noAwaitInLoops: one read per case
				expect((await read(user)).homePinned).toBe(pinned);
			}
		}
	});

	test("on top of For You, Trending and Recent for everyone, newest pin first", async () => {
		const older = await makePost(alice);
		const newer = await makePost(bob);
		await pin(mod, newer);
		await sleep(5); // two pins in one millisecond would tie
		await pin(mod, older);
		for (const scope of ["all", "trending", "foryou"]) {
			for (const user of [null, bob]) {
				// biome-ignore lint/performance/noAwaitInLoops: one read per case
				expect(await pinnedIds(`scope=${scope}`, user)).toEqual([older, newer]);
			}
		}
	});

	test("not on narrowed tabs, later pages or a profile", async () => {
		const id = await makePost(alice);
		await pin(mod, id);
		for (const query of [
			"scope=news",
			"scope=users",
			"scope=following",
			`author=${alice.steamId}`,
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one read per case
			expect(await pinnedIds(query, bob)).toEqual([]);
		}
		const first = await getJson<Page>(
			"/api/social/feed?scope=all&limit=1",
			bob
		);
		expect(first.nextCursor).not.toBeNull();
		const next = `scope=all&limit=1&cursor=${first.nextCursor}`;
		expect(await pinnedIds(next, bob)).toEqual([]);
	});

	test("not when the feed's filter leaves them out (#1707)", async () => {
		const id = await makePost(alice);
		await pin(mod, id);
		expect(await pinnedIds("scope=all&hide=casino", bob)).toEqual([id]);
		expect(await pinnedIds("scope=all&hide=posts", bob)).toEqual([]);
		expect(await pinnedIds("scope=all&from=following", bob)).toEqual([]);
	});

	test("not for a player who blocked the author (#4315)", async () => {
		const byAlice = await makePost(alice);
		const byMod = await makePost(mod);
		await pin(mod, byAlice);
		await sleep(5); // two pins in one millisecond would tie
		await pin(mod, byMod);
		await BlockModel.create({
			blockedId: oid(alice.id),
			blockerId: oid(bob.id),
		});
		try {
			for (const scope of ["all", "trending", "foryou"]) {
				// biome-ignore lint/performance/noAwaitInLoops: one read per case
				expect(await pinnedIds(`scope=${scope}`, bob)).toEqual([byMod]);
			}
			// A block is one way, and nobody else's.
			for (const user of [null, alice, admin]) {
				// biome-ignore lint/performance/noAwaitInLoops: one read per case
				expect(await pinnedIds("scope=all", user)).toEqual([byMod, byAlice]);
			}
		} finally {
			await BlockModel.deleteMany({ blockerId: oid(bob.id) });
		}
	});

	test("not from a news bot the player muted, nor with all news hidden", async () => {
		const bot = await NewsBotModel.create({
			name: "Pinned headlines",
			slug: "pinned-headlines",
		});
		const news = await PostModel.create({
			botId: bot._id,
			kind: "news",
			payload: { excerpt: "", link: "https://example.com/1", title: "Hi" },
		});
		const said = await makePost(alice);
		await pin(mod, String(news._id));
		await sleep(5); // two pins in one millisecond would tie
		await pin(mod, said);
		const both = [said, String(news._id)];
		expect(await pinnedIds("scope=all", bob)).toEqual(both);
		const userId = oid(bob.id);
		try {
			for (const prefs of [
				{ hideAll: false, mutedBotIds: [bot._id] },
				{ hideAll: true, mutedBotIds: [] },
			]) {
				// biome-ignore lint/performance/noAwaitInLoops: one choice after the other
				await NewsPrefsModel.updateOne({ userId }, prefs, { upsert: true });
				for (const scope of ["all", "trending", "foryou"]) {
					// biome-ignore lint/performance/noAwaitInLoops: one read per case
					expect(await pinnedIds(`scope=${scope}`, bob)).toEqual([said]);
				}
			}
			expect(await pinnedIds("scope=all", null)).toEqual(both);
		} finally {
			await NewsPrefsModel.deleteMany({ userId });
		}
	});

	test("unpinned, it is back in its own place only", async () => {
		const id = await makePost(alice);
		await pin(mod, id);
		expect(await pinnedIds("scope=all", null)).toEqual([id]);
		await pin(mod, id, false);
		const page = await getJson<Page>("/api/social/feed?scope=all", null);
		expect(page.pinned).toEqual([]);
		expect(page.items.find((p) => p.id === id)?.homePinned).toBe(false);
	});

	test("a deleted post leaves the pins and stays unpinned once restored", async () => {
		const id = await makePost(alice);
		await pin(mod, id);
		expect(
			(await call("DELETE", `/api/social/posts/${id}`, alice)).status
		).toBe(200);
		expect(await pinnedIds("scope=all", null)).toEqual([]);
		await PostModel.updateOne({ _id: id }, { deleted: DELETED.visible });
		expect(await pinnedIds("scope=all", null)).toEqual([]);
	});
});

describe("staff log and limits", () => {
	test("pin and unpin each write one line; repeating changes nothing", async () => {
		const id = await makePost(alice);
		const pins = new RegExp(`" pinned feed post ${id} by "${alice.steamId}"`);
		const unpins = new RegExp(
			`" unpinned feed post ${id} by "${alice.steamId}"`
		);
		await pin(mod, id);
		const first = await PostModel.findById(id).lean();
		await pin(mod, id);
		expect((await PostModel.findById(id).lean())?.homePinnedAt).toEqual(
			first?.homePinnedAt
		);
		await pin(mod, id, false);
		expect(await logged(mod, pins)).toBe(1);
		expect(await logged(mod, unpins)).toBe(1);
	});

	test("missing 404, guild-only 409, more than five 409", async () => {
		const missing = await pin(mod, newId());
		expect(missing.status).toBe(404);
		expect((await pin(mod, "nope")).status).toBe(400);

		const guildOnly = await PostModel.create({
			authorId: oid(alice.id),
			authorSteamId: alice.steamId,
			guildId: oid(newId()),
			guildOnly: true,
			kind: "user",
			message: "members only",
		});
		const res = await pin(mod, String(guildOnly._id));
		expect(res.status).toBe(409);
		expect(await codeOf(res)).toBe("GUILD_ONLY");

		const ids = await Promise.all(
			Array.from({ length: 6 }, () => makePost(alice))
		);
		for (const id of ids.slice(0, 5)) {
			// biome-ignore lint/performance/noAwaitInLoops: pins in order
			expect((await pin(mod, id)).status).toBe(200);
		}
		const sixth = await pin(mod, ids[5] ?? "");
		expect(sixth.status).toBe(409);
		expect(await codeOf(sixth)).toBe("PIN_LIMIT");
		expect(await pinnedIds("scope=all", null)).toHaveLength(5);
	});
});

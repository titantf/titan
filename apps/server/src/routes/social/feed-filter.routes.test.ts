// The feed's filter over HTTP (#1707): GET /api/social/feed with from, hide,
// show and rarity in Recent, Trending and For You, and the filter a player
// saves, GET/PUT /api/social/feed/filter.
import { beforeEach, describe, expect, test } from "bun:test";

import type { FeedPost } from "../../services/social/posts";
import {
	callApi,
	crew,
	db,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "../guilds-test-kit";

const {
	FeedFilterModel,
	FeedRankingModel,
	FollowModel,
	ForumThreadModel,
	NewsBotModel,
	PostModel,
	ProfileModel,
	mongoose,
} = db;

registerGuildTestDb();

const MINUTE = 60_000;
const SCOPES = ["all", "trending", "foryou"] as const;
const FILTER = "/api/social/feed/filter";

interface Page {
	items: FeedPost[];
	nextCursor: string | null;
	threads: { id: string }[];
}

const CASINO = { kind: "safe_status", payload: { safeNumber: 135 } };
const WEDDING = { kind: "marriage", payload: { accepterName: "Ana" } };
const drop = (quality: string) => ({
	kind: "rare_drop",
	payload: { items: [{ name: "A hat", quality }] },
});

/** A liked post `minutes` old: it is in Recent and in Trending. */
async function post(
	minutes: number,
	extra: Record<string, unknown> = {},
	by?: TestUser
): Promise<string> {
	const doc = await PostModel.create({
		...(by ? { authorId: by.id, authorSteamId: by.steamId } : {}),
		createdAt: new Date(Date.now() - minutes * MINUTE),
		kind: "user",
		likeCount: 5,
		message: "A post",
		...extra,
	});
	return String(doc._id);
}

async function read(user: TestUser | null, query: string): Promise<Page> {
	const res = await callApi("GET", `/api/social/feed?${query}`, user);
	expect(res.status).toBe(200);
	return (await res.json()) as Page;
}

const ids = (page: Page) => page.items.map((item) => item.id);
const sorted = (list: string[]) => [...list].sort();

beforeEach(async () => {
	await Promise.all([
		PostModel.deleteMany({}),
		FeedRankingModel.deleteMany({}),
		ForumThreadModel.deleteMany({}),
	]);
});

describe("kinds", () => {
	for (const scope of SCOPES) {
		test(`${scope}: a group, a kind and the only ones left`, async () => {
			const reader = await makeUser();
			const text = await post(1, {}, reader);
			const casino = await post(2, CASINO, reader);
			const wedding = await post(3, WEDDING, reader);
			const seen = async (query: string) =>
				sorted(ids(await read(reader, `scope=${scope}&${query}`)));
			expect(await seen("hide=casino")).toEqual(sorted([text, wedding]));
			expect(await seen("hide=safe_status,marriage")).toEqual([text]);
			expect(await seen("show=casino,together")).toEqual(
				sorted([casino, wedding])
			);
			// A name of a later version hides nothing.
			expect(await seen("hide=nonsense")).toEqual(
				sorted([text, casino, wedding])
			);
		});

		test(`${scope}: pages stay full`, async () => {
			const reader = await makeUser();
			await Promise.all(
				Array.from({ length: 24 }, (_, i) =>
					post(i + 1, i % 2 ? CASINO : {}, reader)
				)
			);
			const query = `scope=${scope}&hide=casino&limit=10`;
			const page = await read(reader, query);
			expect(page.items).toHaveLength(10);
			const more = await read(reader, `${query}&cursor=${page.nextCursor}`);
			expect(more.items).toHaveLength(2);
			expect(more.nextCursor).toBeNull();
			expect(
				[...page.items, ...more.items].every((item) => item.kind === "user")
			).toBe(true);
		});

		test(`${scope}: one more kind off goes on where the reader is`, async () => {
			const reader = await makeUser();
			const made = await Promise.all(
				Array.from({ length: 16 }, (_, i) =>
					post(i + 1, i % 2 ? CASINO : {}, reader)
				)
			);
			const page = await read(reader, `scope=${scope}&limit=10`);
			const more = await read(
				reader,
				`scope=${scope}&hide=casino&limit=10&cursor=${page.nextCursor}`
			);
			expect(ids(more)).toEqual(
				made.filter((id, i) => i % 2 === 0 && !ids(page).includes(id))
			);
		});
	}

	test("new posts are counted with the same filter", async () => {
		const anchor = await post(9);
		await post(3, CASINO);
		const text = await post(2);
		expect(ids(await read(null, `after=${anchor}&hide=casino`))).toEqual([
			text,
		]);
	});

	test("forum threads have a switch too", async () => {
		await post(60);
		const author = await makeUser();
		await ForumThreadModel.create({
			authorId: new mongoose.Types.ObjectId(author.id),
			message: "Hello",
			steamId: author.steamId,
			title: "A thread",
		});
		expect((await read(null, "scope=all")).threads).toHaveLength(1);
		expect(
			(await read(null, "scope=all&hide=thread_new")).threads
		).toHaveLength(0);
		expect(
			(await read(author, "scope=all&from=following")).threads
		).toHaveLength(0);
	});

	test("a profile's posts are never filtered", async () => {
		const author = await makeUser();
		const casino = await post(1, CASINO, author);
		expect(
			ids(await read(null, `author=${author.steamId}&hide=casino`))
		).toEqual([casino]);
	});

	test("a private profile's timeline is for its owner and moderators", async () => {
		const [author, other, mod] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser({ role: "mod" }),
		]);
		const anchor = await post(9);
		const text = await post(1, {}, author);
		const timeline = async (user: TestUser | null, query = "") =>
			ids(await read(user, `author=${author.steamId}${query}`));
		expect(await timeline(null)).toEqual([text]);
		await ProfileModel.updateOne(
			{ steamId: author.steamId },
			{ $set: { "settings.privateProfile": true } }
		);
		expect(await timeline(null)).toEqual([]);
		expect(await timeline(other)).toEqual([]);
		expect(await timeline(other, `&after=${anchor}`)).toEqual([]);
		expect(await timeline(author)).toEqual([text]);
		expect(await timeline(mod)).toEqual([text]);
		// The post itself stays public.
		expect(ids(await read(null, "scope=all"))).toContain(text);
	});

	test("a muted bot stays out of a feed of news alone", async () => {
		const reader = await makeUser();
		const bot = await NewsBotModel.create({
			name: "Headlines",
			slug: "filtered-headlines",
		});
		const news = await post(1, {
			botId: bot._id,
			kind: "news",
			payload: { excerpt: "", link: "https://example.com/1", title: "Hi" },
		});
		expect(ids(await read(reader, "scope=all&show=news"))).toEqual([news]);
		const muted = await callApi(
			"PUT",
			`/api/social/bots/${bot._id}/mute`,
			reader,
			{ body: { muted: true } }
		);
		expect(muted.status).toBe(200);
		expect(ids(await read(reader, "scope=all&show=news"))).toEqual([]);
	});
});

describe("rarity", () => {
	test("leaves lesser drops out, and other posts alone", async () => {
		const rare = await post(1, drop("Rare"));
		const epic = await post(2, drop("Epic"));
		const lost = await post(3, drop("Lost"));
		const text = await post(4);
		expect(ids(await read(null, "scope=all&rarity=epic"))).toEqual([
			epic,
			lost,
			text,
		]);
		expect(
			ids(await read(null, "scope=all&rarity=rare&show=rare_drop"))
		).toEqual([rare, epic, lost]);
	});
});

describe("whose posts", () => {
	for (const scope of ["all", "trending"] as const) {
		test(`${scope}: people you follow, with kinds`, async () => {
			const [reader, friend, stranger] = await Promise.all([
				makeUser(),
				makeUser(),
				makeUser(),
			]);
			await FollowModel.create({
				followeeId: friend.id,
				followerId: reader.id,
			});
			const text = await post(1, {}, friend);
			const casino = await post(2, CASINO, friend);
			const other = await post(3, {}, stranger);
			const query = `scope=${scope}&from=following`;
			expect(sorted(ids(await read(reader, query)))).toEqual(
				sorted([text, casino])
			);
			expect(ids(await read(reader, `${query}&hide=casino`))).toEqual([text]);
			// Trending is stored: nobody gets the order of someone's friends.
			expect(ids(await read(null, `scope=${scope}`))).toContain(other);
			expect(ids(await read(stranger, query))).not.toContain(text);
			expect(ids(await read(null, query))).toEqual([]);
		});
	}

	test("your guild: its posts, the guild-only ones for members alone", async () => {
		const { guild, member, officer } = await crew();
		await PostModel.deleteMany({});
		const outsider = await makeUser();
		const only = await post(1, { guildId: guild.id, guildOnly: true }, officer);
		const open = await post(2, { guildId: guild.id }, officer);
		await post(3, {}, outsider);
		const query = "scope=all&from=guild";
		expect(ids(await read(member, query))).toEqual([only, open]);
		expect(ids(await read(outsider, query))).toEqual([]);
		expect(ids(await read(outsider, "scope=all&hide=casino"))).not.toContain(
			only
		);
	});
});

describe("the saved filter", () => {
	const NOTHING = { from: "everyone", off: [], rarity: null };

	test("needs an account", async () => {
		expect((await callApi("GET", FILTER, null)).status).toBe(401);
		expect((await callApi("PUT", FILTER, null, { body: NOTHING })).status).toBe(
			401
		);
	});

	test("comes back as saved, one per player", async () => {
		const [ana, ben] = await Promise.all([makeUser(), makeUser()]);
		const saved = async (user: TestUser) =>
			(await callApi("GET", FILTER, user)).json();
		const save = (body: unknown) => callApi("PUT", FILTER, ana, { body });
		expect(await saved(ana)).toEqual(NOTHING);

		const res = await save({
			from: "guild",
			off: ["lfg", "later_kind", "safe_status", "lfg"],
			rarity: "epic",
		});
		expect(res.status).toBe(200);
		const kept = { from: "guild", off: ["safe_status", "lfg"], rarity: "epic" };
		expect(await res.json()).toEqual(kept);
		expect(await saved(ana)).toEqual(kept);
		expect(await saved(ben)).toEqual(NOTHING);

		expect((await save(NOTHING)).status).toBe(200);
		expect(await saved(ana)).toEqual(NOTHING);
		expect(await FeedFilterModel.countDocuments({ userId: ana.id })).toBe(1);
	});

	test("refuses what is no filter", async () => {
		const user = await makeUser();
		for (const body of [
			{},
			{ ...NOTHING, from: "me" },
			{ ...NOTHING, rarity: "shiny" },
			{ ...NOTHING, more: true },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: names the body that got through
			const res = await callApi("PUT", FILTER, user, { body });
			expect(res.status).toBe(400);
		}
	});
});

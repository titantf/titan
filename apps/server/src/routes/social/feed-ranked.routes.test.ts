// The ranked feeds over HTTP (#507), GET /api/social/feed?scope=trending and
// ?scope=foryou: their order, pages that neither repeat nor skip a post while
// likes move, what signed-out visitors get, and that guild-only posts, muted
// news and hidden posts stay out of both.
import { beforeEach, describe, expect, test } from "bun:test";

import type { FeedPost } from "../../services/social/posts";
import {
	call,
	callApi,
	crew,
	db,
	errorCode,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "../guilds-test-kit";

const {
	FeedRankingModel,
	FollowModel,
	GameServerModel,
	NewsBotModel,
	PostModel,
	ServerConnectModel,
} = db;

registerGuildTestDb();

const HOUR = 3_600_000;
const SCOPES = ["trending", "foryou"] as const;

interface Page {
	items: FeedPost[];
	nextCursor: string | null;
}

/** A post `hours` old; `by` nobody in particular unless given. */
async function post(
	hours: number,
	extra: Record<string, unknown> = {},
	by?: TestUser
): Promise<string> {
	const doc = await PostModel.create({
		...(by ? { authorId: by.id, authorSteamId: by.steamId } : {}),
		createdAt: new Date(Date.now() - hours * HOUR),
		kind: "user",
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

const first = async (user: TestUser | null, scope: string) =>
	ids(await read(user, `scope=${scope}&limit=100`));

/** Every page from `cursor` on. */
async function rest(
	user: TestUser | null,
	scope: string,
	cursor: string | null
): Promise<string[]> {
	const all: string[] = [];
	let next = cursor;
	while (next) {
		// biome-ignore lint/performance/noAwaitInLoops: each page needs the cursor of the one before
		const page = await read(user, `scope=${scope}&limit=10&cursor=${next}`);
		all.push(...ids(page));
		next = page.nextCursor;
	}
	return all;
}

// Each test reads its own posts: Trending is shared for two minutes.
beforeEach(async () => {
	await Promise.all([
		PostModel.deleteMany({}),
		FeedRankingModel.deleteMany({}),
		ServerConnectModel.deleteMany({}),
	]);
});

describe("Trending", () => {
	test("ranks by likes and comments, halved with every day of age", async () => {
		const likedOldest = await post(72, { likeCount: 16 }); // 16 / 8 = 2
		const commented = await post(24, { commentCount: 2 }); // 6 / 2 = 3
		const fresh = await post(1, { likeCount: 1 }); // about 1
		await post(0.5); // nobody reacted
		await post(24 * 120, { likeCount: 500 }); // out of every window
		expect(await first(null, "trending")).toEqual([
			commented,
			likedOldest,
			fresh,
		]);
	});

	test("looks at the last week alone once it holds a page", async () => {
		const month = await post(24 * 20, { likeCount: 3 });
		expect(await first(null, "trending")).toEqual([month]);
		await Promise.all(
			Array.from({ length: 25 }, (_, i) => post(i + 1, { likeCount: 1 }))
		);
		await FeedRankingModel.deleteMany({});
		const now = await first(null, "trending");
		expect(now).toHaveLength(25);
		expect(now).not.toContain(month);
	});
});

describe("For You", () => {
	test("signed out it is Trending", async () => {
		await Promise.all(
			Array.from({ length: 14 }, (_, i) => post(i, { likeCount: i + 1 }))
		);
		const trending = await read(null, "scope=trending&limit=10");
		const forYou = await read(null, "scope=foryou&limit=10");
		expect(ids(forYou)).toEqual(ids(trending));
		expect(await rest(null, "foryou", forYou.nextCursor)).toEqual(
			await rest(null, "trending", trending.nextCursor)
		);
	});

	test("mixes people you follow, your guild, where you play and popular posts", async () => {
		const { guild, member, officer } = await crew();
		await PostModel.deleteMany({}); // the post about the new guild
		const [friend, fan, stranger] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(),
		]);
		await FollowModel.create({ followeeId: friend.id, followerId: member.id });
		const [mine, sameMode, other] = await Promise.all(
			[["mvm"], ["mvm", "new"], ["jailbreak", "new"]].map((tags, i) =>
				GameServerModel.create({ address: `10.5.0.7:2701${i}`, tags })
			)
		);
		const joined = (
			user: TestUser,
			serverId?: NonNullable<typeof mine>["_id"]
		) =>
			ServerConnectModel.create({
				createdAt: new Date(Date.now() - 24 * HOUR),
				server: "Titan.TF | Two Cities",
				serverId,
				steamId: user.steamId,
			});
		await Promise.all([
			joined(member, mine?._id),
			joined(fan, sameMode?._id),
			joined(stranger, other?._id),
		]);
		const own = await post(20, {}, member); // 12 h head start
		const followed = await post(14, {}, friend);
		const guildmate = await post(15, {}, officer);
		const onGuildPage = await post(16, { guildId: guild.id });
		const sameServers = await post(5, {}, fan); // 4 h
		const popular = await post(3, { likeCount: 1 }, stranger); // 2 h
		const raid = await post(9, {
			kind: "daily_raid",
			payload: { gamemode: "Two Cities" },
		});
		const unknownAuthor = await post(1, {}, stranger);
		const otherRaid = await post(1, {
			kind: "daily_raid",
			payload: { gamemode: "Jailbreak" },
		});
		const items = await first(member, "foryou");
		expect(items).toEqual([
			popular, // 3 - 2 = 1
			sameServers, // 5 - 4 = 1, but older
			followed, // 14 - 12 = 2
			guildmate, // 3
			onGuildPage, // 4
			raid, // 9 - 4 = 5
			own, // 8
		]);
		expect(items).not.toContain(unknownAuthor);
		expect(items).not.toContain(otherRaid);
	});

	test("is each player's own: nobody pages through another one's", async () => {
		const [ana, ben] = await Promise.all([makeUser(), makeUser()]);
		await Promise.all(Array.from({ length: 12 }, (_, i) => post(i, {}, ana)));
		const page = await read(ana, "scope=foryou&limit=10");
		expect(page.items).toHaveLength(10);
		const cursor = `limit=10&cursor=${page.nextCursor}`;
		expect((await read(ana, `scope=foryou&${cursor}`)).items).toHaveLength(2);
		for (const user of [ben, null]) {
			// biome-ignore lint/performance/noAwaitInLoops: one reader after another
			expect(await read(user, `scope=foryou&${cursor}`)).toMatchObject({
				items: [],
				nextCursor: null,
			});
		}
		expect(await first(ben, "foryou")).toEqual([]);
	});
});

describe("pages", () => {
	for (const scope of SCOPES) {
		test(`${scope} neither repeats nor skips while likes move`, async () => {
			const user = await makeUser();
			const all = await Promise.all(
				Array.from({ length: 34 }, (_, i) =>
					post(i, { likeCount: 40 - i }, user)
				)
			);
			const page = await read(user, `scope=${scope}&limit=10`);
			const seen = ids(page);
			expect(seen).toHaveLength(10);
			const later = all.filter((id) => !seen.includes(id));
			const [bumped, removed] = [later.at(-1), later.at(5)];
			await Promise.all([
				PostModel.updateOne({ _id: bumped }, { $set: { likeCount: 9000 } }),
				PostModel.updateOne({ _id: seen[0] }, { $set: { likeCount: 0 } }),
				PostModel.updateOne({ _id: removed }, { $set: { deleted: 1 } }),
				post(0, { likeCount: 9000 }, user),
			]);
			const more = await rest(user, scope, page.nextCursor);
			const read34 = [...seen, ...more];
			expect(new Set(read34).size).toBe(read34.length);
			expect(new Set(read34)).toEqual(
				new Set(all.filter((id) => id !== removed))
			);
		});

		test(`${scope} refuses a broken cursor and ends on an expired one`, async () => {
			const user = await makeUser();
			await Promise.all(
				Array.from({ length: 12 }, (_, i) => post(i, { likeCount: 1 }, user))
			);
			const { nextCursor } = await read(user, `scope=${scope}&limit=10`);
			const broken = await callApi(
				"GET",
				`/api/social/feed?scope=${scope}&cursor=nonsense`,
				user
			);
			expect(broken.status).toBe(400);
			expect(await errorCode(broken)).toBe("INVALID_CURSOR");
			await FeedRankingModel.deleteMany({});
			expect(
				await read(user, `scope=${scope}&limit=10&cursor=${nextCursor}`)
			).toMatchObject({ items: [], nextCursor: null });
		});

		test(`${scope} never takes a new post through after=`, async () => {
			const user = await makeUser();
			const anchor = await post(2, { likeCount: 1 }, user);
			await post(1, { likeCount: 5 }, user);
			expect(
				(await read(user, `scope=${scope}&after=${anchor}`)).items
			).toEqual([]);
			expect((await read(user, `after=${anchor}`)).items).toHaveLength(1);
		});

		test(`${scope} of one author is that author's timeline`, async () => {
			const user = await makeUser();
			const older = await post(5, { likeCount: 50 }, user);
			const newer = await post(1, {}, user);
			const page = await read(user, `scope=${scope}&author=${user.steamId}`);
			expect(ids(page)).toEqual([newer, older]);
		});
	}
});

describe("what stays out", () => {
	test("guild-only posts reach their guild's members alone", async () => {
		const { guild, member, officer } = await crew();
		const [outsider, left] = await Promise.all([makeUser(), makeUser()]);
		// An outsider who follows the author and liked posts all around it.
		await FollowModel.create({
			followeeId: officer.id,
			followerId: outsider.id,
		});
		expect((await call("POST", `/${guild.tag}/join`, left)).status).toBe(200);
		const only = await post(
			2,
			{ commentCount: 50, guildId: guild.id, guildOnly: true, likeCount: 50 },
			officer
		);
		await Promise.all(
			Array.from({ length: 12 }, (_, i) =>
				post(i / 10, { likeCount: 200 }, officer)
			)
		);
		// Not on the first page: the order is stored with it, not shown yet.
		const page = await read(left, "scope=foryou&limit=10");
		expect(ids(page)).not.toContain(only);
		expect(await first(left, "foryou")).toContain(only);
		expect((await call("POST", `/${guild.tag}/leave`, left)).status).toBe(200);
		expect(await rest(left, "foryou", page.nextCursor)).not.toContain(only);
		for (const user of [outsider, left, null]) {
			for (const scope of SCOPES) {
				// biome-ignore lint/performance/noAwaitInLoops: names the reader it leaks to
				expect(await first(user, scope)).not.toContain(only);
			}
		}
		expect(await first(member, "foryou")).toContain(only);
		// Trending is one order for the whole site: public posts only.
		expect(await first(member, "trending")).not.toContain(only);
	});

	test("later pages of nobody's guild or follows are empty", async () => {
		const { guild, member, officer } = await crew();
		await Promise.all(
			Array.from({ length: 12 }, (_, i) =>
				post(i, { guildId: guild.id, likeCount: 1 }, officer)
			)
		);
		const empty = { items: [], nextCursor: null };
		const open = await read(null, "scope=trending&limit=10");
		const next = `scope=trending&limit=10&cursor=${open.nextCursor}`;
		expect((await read(null, next)).items).toHaveLength(2);
		for (const from of ["guild", "following"]) {
			// biome-ignore lint/performance/noAwaitInLoops: names the filter that leaks
			expect(await read(null, `${next}&from=${from}`)).toMatchObject(empty);
		}
		// Who leaves the guild halfway down its feed sees no more of it.
		const own = "scope=trending&limit=10&from=guild";
		const mine = await read(member, own);
		expect(mine.items).toHaveLength(10);
		expect((await call("POST", `/${guild.tag}/leave`, member)).status).toBe(
			200
		);
		expect(
			await read(member, `${own}&cursor=${mine.nextCursor}`)
		).toMatchObject(empty);
	});

	test("muted bots and hidden news win over both", async () => {
		const reader = await makeUser();
		const bot = await NewsBotModel.create({
			name: "Headlines",
			slug: "ranked-headlines",
		});
		const news = await post(1, {
			botId: bot._id,
			kind: "news",
			likeCount: 30,
			payload: { excerpt: "", link: "https://example.com/1", title: "Hi" },
		});
		const said = await post(2, { likeCount: 1 });
		const set = async (path: string, method: string, body: unknown) =>
			expect((await callApi(method, path, reader, { body })).status).toBe(200);
		const mute = (muted: boolean) =>
			set(`/api/social/bots/${bot._id}/mute`, "PUT", { muted });
		const seen = async () => [
			await first(reader, "trending"),
			await first(reader, "foryou"),
		];
		const both = [news, said];
		expect(await seen()).toEqual([both, both]);
		await mute(true);
		expect(await seen()).toEqual([[said], [said]]);
		await mute(false);
		await set("/api/social/news/prefs", "PATCH", { hideAll: true });
		expect(await seen()).toEqual([[said], [said]]);
		// Someone else's choices change nothing for a visitor.
		expect(await first(null, "trending")).toEqual(both);
	});

	test("removed posts and posts with no text to show", async () => {
		const reader = await makeUser();
		const shown = await post(3, { likeCount: 1 });
		await post(1, { deleted: 2, likeCount: 90 });
		await post(1, { kind: "safe_exploded", likeCount: 90 });
		for (const scope of SCOPES) {
			// biome-ignore lint/performance/noAwaitInLoops: one scope after the other
			expect(await first(reader, scope)).toEqual([shown]);
		}
	});
});

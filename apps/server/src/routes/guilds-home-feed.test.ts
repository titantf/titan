// Guild posts in the home feed (issue #741): members get their guild's posts,
// guild-only ones too, with the guild's badge and the rights they have on the
// guild page; the Guild scope is their guild alone. A guild-only post never
// reaches anyone else: a visitor, a player of no guild, a player of another
// guild or a member who left, whatever the scope.
import { beforeAll, describe, expect, test } from "bun:test";
import type { GuildPostRights } from "@hype/contracts/guild-social";

import type { GuildFeedPost } from "../services/guilds/posts";
import type { FeedPost } from "../services/social/posts";
import {
	call,
	callApi,
	createGuild,
	crew,
	db,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const { PostModel } = db;

registerGuildTestDb();

const SECRET = "marmaladesecret";

type HomePost = FeedPost & Partial<GuildPostRights>;
type Crew = Awaited<ReturnType<typeof crew>>;
let guild: Crew["guild"];
let member: TestUser;
let officer: TestUser;
let owner: TestUser;
let outsider: TestUser;
let rival: TestUser;
let left: TestUser;
/** A public post older than every guild post (the `after` anchor). */
let anchor: string;
let founded: string;
/** The feed's posts about who joined the guild (#755). */
let joins: string[];
/** Guild-only, by the member. */
let only: string;
/** For everyone, by the officer. */
let open: string;
/** A post off any guild page. */
let plain: string;

async function write(user: TestUser, content: string, guildOnly: boolean) {
	const res = await call("POST", `/${guild.tag}/posts`, user, {
		body: { content, guildOnly },
	});
	expect(res.status).toBe(201);
	return ((await res.json()) as { post: GuildFeedPost }).post.id;
}

async function feed(user: TestUser | null, query: string) {
	const res = await callApi("GET", `/api/social/feed?${query}`, user);
	expect(res.status).toBe(200);
	return ((await res.json()) as { items: HomePost[] }).items;
}

const byId = (items: HomePost[], id: string) =>
	items.find((post) => post.id === id);

beforeAll(async () => {
	({ guild, member, officer, owner } = await crew());
	outsider = await makeUser();
	rival = await makeUser();
	left = await makeUser();
	await createGuild(rival);
	expect((await call("POST", `/${guild.tag}/join`, left)).status).toBe(200);
	const old = await PostModel.create({
		authorId: outsider.id,
		createdAt: new Date(Date.now() - 3_600_000),
		kind: "user",
		message: "An older public post",
	});
	anchor = String(old._id);
	const founding = await PostModel.findOne({
		kind: "guild_founded",
		refId: guild.id,
	}).lean();
	founded = String(founding?._id);
	const joined = await PostModel.find({
		kind: "guild_joined",
		refId: guild.id,
	}).lean();
	joins = joined.map((post) => String(post._id));
	expect(joins).toHaveLength(3);
	only = await write(member, `${SECRET} for the guild`, true);
	open = await write(officer, "Hello everyone from the guild", false);
	const res = await callApi("POST", "/api/social/posts", outsider, {
		body: { content: "A post off any guild page" },
	});
	expect(res.status).toBe(201);
	plain = ((await res.json()) as { post: FeedPost }).post.id;
	expect((await call("POST", `/${guild.tag}/leave`, left)).status).toBe(200);
}, 60_000);

describe("members", () => {
	test("meet both posts in the home feed, with the guild's badge", async () => {
		for (const user of [member, officer, owner]) {
			// biome-ignore lint/performance/noAwaitInLoops: one reader after another
			const items = await feed(user, "limit=50");
			expect(byId(items, only)?.guild).toMatchObject({
				only: true,
				tag: guild.tag,
			});
			expect(byId(items, open)?.guild).toMatchObject({
				only: false,
				tag: guild.tag,
			});
			expect(byId(items, plain)?.guild).toBeNull();
		}
		const newer = await feed(member, `after=${anchor}`);
		expect(byId(newer, only)).toBeDefined();
		const mine = await feed(member, `author=${member.steamId}`);
		expect(byId(mine, only)).toBeDefined();
	});

	test("the Guild scope is their guild's posts, its founding and who joined", async () => {
		const items = await feed(member, "limit=50&scope=guild");
		expect(new Set(items.map((p) => p.id))).toEqual(
			new Set([only, open, founded, ...joins])
		);
		const newer = await feed(member, `after=${anchor}&scope=guild`);
		expect(new Set(newer.map((p) => p.id))).toEqual(
			new Set([only, open, founded, ...joins])
		);
	});

	test("officers pin and remove there, members and others do not", async () => {
		const forOfficer = await feed(officer, "limit=50");
		expect(byId(forOfficer, only)).toMatchObject({
			canPin: true,
			canRemove: true,
		});
		// Nobody removes their own post as an officer (they delete it).
		expect(byId(forOfficer, open)).toMatchObject({ canRemove: false });
		const forMember = await feed(member, "limit=50");
		expect(byId(forMember, only)).toMatchObject({
			canPin: false,
			canRemove: false,
		});
		const forOutsider = byId(await feed(outsider, "limit=50"), open);
		expect(forOutsider?.canPin).toBeUndefined();
		expect(forOutsider?.canRemove).toBeUndefined();
	});

	test("a pin shows in the feed, a removal takes the post out", async () => {
		const pin = await call("PUT", `/${guild.tag}/posts/${only}/pin`, officer, {
			body: { pinned: true },
		});
		expect(pin.status).toBe(200);
		const pinned = byId(await feed(member, "limit=50"), only);
		expect(pinned?.guild?.pinned).toBe(true);
		// Read on its own (its page, the dialog) it says so too (#1575).
		const own = await callApi("GET", `/api/social/posts/${only}`, member);
		const { post } = (await own.json()) as { post: FeedPost };
		expect(post.guild).toMatchObject({ pinned: true, tag: guild.tag });
		const gone = await call("DELETE", `/${guild.tag}/posts/${open}`, owner);
		expect(gone.status).toBe(200);
		for (const scope of ["all", "guild"]) {
			// biome-ignore lint/performance/noAwaitInLoops: two scopes
			const items = await feed(member, `limit=50&scope=${scope}`);
			expect(byId(items, open)).toBeUndefined();
		}
	});
});

describe("everyone else", () => {
	const OTHERS: [string, () => TestUser | null][] = [
		["a visitor", () => null],
		["a player of no guild", () => outsider],
		["a player of another guild", () => rival],
		["a member who left", () => left],
	];
	const queries = () => [
		"limit=50",
		"limit=50&scope=users",
		"limit=50&scope=following",
		"limit=50&scope=guild",
		"limit=50&scope=trending",
		"limit=50&scope=foryou",
		`after=${anchor}`,
		`after=${anchor}&scope=guild`,
		`author=${member.steamId}`,
	];

	for (const [who, user] of OTHERS) {
		test(`${who} never gets the guild-only post`, async () => {
			for (const query of queries()) {
				// biome-ignore lint/performance/noAwaitInLoops: one page after another names the one that leaks
				const res = await callApi("GET", `/api/social/feed?${query}`, user());
				const body = await res.text();
				const leaks = body.includes(only) || body.includes(SECRET);
				expect([query, res.status, leaks]).toEqual([query, 200, false]);
			}
		});
	}

	test("the Guild scope is empty without a guild", async () => {
		expect(await feed(null, "limit=50&scope=guild")).toEqual([]);
		expect(await feed(outsider, "limit=50&scope=guild")).toEqual([]);
		expect(await feed(left, "limit=50&scope=guild")).toEqual([]);
	});
});

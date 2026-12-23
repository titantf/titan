// Who meets a guild-only post, anywhere (issue #688): a signed-out visitor, a
// player of no guild, a member, a member who left and a site moderator, on
// every surface that shows activity posts, and for every write. Then what a
// staff removal, a deleted account and a data export do with such a post.
// The model hides them by default, so its own reads are checked as well.
import { beforeAll, describe, expect, test } from "bun:test";
import type { AccountExport } from "@hype/contracts/account-data";

import type { GuildFeedPost } from "../services/guilds/posts";
import {
	call,
	callApi,
	crew,
	db,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const {
	DELETED,
	mongoose,
	NotificationModel,
	PostLikeModel,
	PostModel,
	ReplyModel,
	ServerLogModel,
	WITH_GUILD_ONLY,
} = db;
const { eraseAccount } = await import("../services/core/account-data/delete");
const { buildAccountExport } = await import(
	"../services/core/account-data/export"
);
const { reindexSocialCounters } = await import("../services/social/counters");

registerGuildTestDb();

const SECRET = "xylophonesecret";
/** Admin XP pay notes (services/admin-xp) are logged beside a staff removal. */
const ADMIN_XP_LINE = / team XP: /;

type Crew = Awaited<ReturnType<typeof crew>>;
let guild: Crew["guild"];
let member: TestUser;
let officer: TestUser;
let owner: TestUser;
let left: TestUser;
let outsider: TestUser;
let mod: TestUser;
/** A public post older than every guild post (the `after` anchor). */
let anchor: string;
/** Guild-only posts: by a member, and by someone who then left. */
let post: string;
let leftPost: string;
let comment: string;

async function write(user: TestUser, content: string, guildOnly = true) {
	const res = await call("POST", `/${guild.tag}/posts`, user, {
		body: { content, guildOnly },
	});
	expect(res.status).toBe(201);
	return ((await res.json()) as { post: GuildFeedPost }).post.id;
}

const social = (
	method: string,
	path: string,
	user: TestUser | null,
	body?: unknown
) => callApi(method, `/api/social${path}`, user, { body });

async function say(user: TestUser, postId: string, content: string) {
	const res = await social("POST", `/posts/${postId}/comments`, user, {
		content,
	});
	expect(res.status).toBe(201);
	return ((await res.json()) as { comment: { id: string } }).comment.id;
}

const SOCIAL_NOTICE = /^social\./;

const inboxOf = (user: TestUser) =>
	NotificationModel.countDocuments({
		recipientId: new mongoose.Types.ObjectId(user.id),
		type: SOCIAL_NOTICE,
	});

beforeAll(async () => {
	({ guild, member, officer, owner } = await crew());
	left = await makeUser();
	outsider = await makeUser();
	mod = await makeUser({ role: "mod" });
	expect((await call("POST", `/${guild.tag}/join`, left)).status).toBe(200);
	const old = await PostModel.create({
		authorId: outsider.id,
		createdAt: new Date(Date.now() - 3_600_000),
		kind: "user",
		message: "An older public post",
	});
	anchor = String(old._id);
	post = await write(
		member,
		`${SECRET} for @${outsider.steamId} and @${officer.steamId}`
	);
	leftPost = await write(left, `${SECRET} by someone who leaves`);
	comment = await say(member, post, `${SECRET} in a comment`);
	await say(left, post, "I was here");
	expect((await call("POST", `/${guild.tag}/leave`, left)).status).toBe(200);
}, 60_000);

/** Everyone who must not know the post exists. */
const STRANGERS: [string, () => TestUser | null][] = [
	["a visitor", () => null],
	["a player outside the guild", () => outsider],
	["a member who left", () => left],
];

/** Every read that lists or shows posts. */
const surfaces = (): string[] => [
	"/api/social/feed?limit=50",
	"/api/social/feed?limit=50&scope=users",
	"/api/social/feed?limit=50&scope=following",
	"/api/social/feed?limit=50&scope=guild",
	"/api/social/feed?limit=50&scope=trending",
	"/api/social/feed?limit=50&scope=foryou",
	`/api/social/feed?after=${anchor}`,
	`/api/social/feed?after=${anchor}&scope=guild`,
	"/api/social/feed/latest",
	`/api/social/feed?author=${member.steamId}`,
	`/api/social/feed?author=${left.steamId}`,
	"/api/social/home",
	`/api/social/profiles/${member.steamId}`,
	`/api/social/profiles/${left.steamId}`,
	"/api/social/rss/activity",
	`/api/core/search?q=${SECRET}`,
	`/api/guilds/${guild.tag}`,
	`/api/guilds/${guild.tag}/posts`,
	`/api/guilds/${guild.tag}/activity`,
];

const leaks = (body: string) =>
	[SECRET, post, leftPost, comment].some((secret) => body.includes(secret));

describe("reading", () => {
	for (const [who, user] of STRANGERS) {
		test(`${who} meets it nowhere`, async () => {
			for (const url of surfaces()) {
				// biome-ignore lint/performance/noAwaitInLoops: one page after another names the one that leaks
				const res = await callApi("GET", url, user());
				expect([url, res.status]).toEqual([url, 200]);
				expect([url, leaks(await res.text())]).toEqual([url, false]);
			}
			for (const id of [post, leftPost]) {
				// biome-ignore lint/performance/noAwaitInLoops: as above
				expect((await social("GET", `/posts/${id}`, user())).status).toBe(404);
				expect(
					(await social("GET", `/posts/${id}/comments`, user())).status
				).toBe(404);
			}
		});
	}

	test("members and moderators read it on the guild page and its own page", async () => {
		for (const user of [member, officer, owner, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: one reader after another
			const page = await call("GET", `/${guild.tag}/posts`, user);
			const { items, viewer } = (await page.json()) as {
				items: GuildFeedPost[];
				viewer: { canPost: boolean };
			};
			expect(items.map((p) => p.id)).toEqual([leftPost, post]);
			expect(viewer.canPost).toBe(user !== mod);
			const one = await social("GET", `/posts/${post}`, user);
			expect(one.status).toBe(200);
			expect(await one.text()).toContain(SECRET);
			const comments = await social("GET", `/posts/${post}/comments`, user);
			expect(await comments.text()).toContain(comment);
		}
	});

	test("members meet it in the home feed, moderators outside do not (#741)", async () => {
		const paths = [
			"/feed?limit=50",
			"/feed?limit=50&scope=guild",
			"/feed?limit=50&scope=foryou",
			`/feed?author=${member.steamId}`,
		];
		for (const user of [member, officer, owner]) {
			for (const path of paths) {
				// biome-ignore lint/performance/noAwaitInLoops: one page after another
				const res = await social("GET", path, user);
				const body = await res.text();
				expect([path, body.includes(post)]).toEqual([path, true]);
			}
		}
		const res = await social("GET", "/feed?limit=50", mod);
		expect(leaks(await res.text())).toBe(false);
	});

	test("every read of the model leaves it out unless it opts in", async () => {
		const _id = new mongoose.Types.ObjectId(post);
		expect(await PostModel.findById(post)).toBeNull();
		expect(await PostModel.findOne({ _id })).toBeNull();
		expect(await PostModel.find({ guildOnly: true })).toEqual([]);
		expect(await PostModel.exists({ _id })).toBeNull();
		expect(await PostModel.countDocuments({ _id })).toBe(0);
		expect(await PostModel.distinct("message", { _id })).toEqual([]);
		expect(await PostModel.aggregate([{ $match: { _id } }])).toEqual([]);
		expect(
			await PostModel.aggregate([
				{ $match: { $text: { $search: SECRET } } },
				{ $project: { message: 1 } },
			])
		).toEqual([]);
		expect(
			await PostModel.aggregate([{ $match: { _id } }]).option(
				WITH_GUILD_ONLY as Record<string, unknown>
			)
		).toHaveLength(1);
		const [answer] = await ReplyModel.find({ _id: comment }).populate("postId");
		expect(answer?.postId).toBeNull();
		const own = await PostModel.findById(post, null, WITH_GUILD_ONLY);
		expect(own?.message).toContain(SECRET);
	});
});

describe("writing", () => {
	const writes = (): [string, string, unknown][] => [
		["PUT", `/posts/${post}/like`, { liked: true }],
		["PUT", `/posts/${post}/subscription`, { subscribed: true }],
		["POST", `/posts/${post}/comments`, { content: "Hello" }],
		["PUT", `/comments/${comment}/like`, { liked: true }],
	];

	test("strangers get the answer of a post that does not exist", async () => {
		for (const user of [outsider, left]) {
			for (const [method, path, body] of writes()) {
				// biome-ignore lint/performance/noAwaitInLoops: one write after another
				const res = await social(method, path, user, body);
				expect([path, res.status]).toEqual([path, 404]);
			}
			const gone = await social("DELETE", `/comments/${comment}`, user);
			expect(gone.status).toBe(404);
			const reported = await Promise.all(
				[
					{ targetId: post, type: "post" },
					{ targetId: comment, type: "comment" },
				].map((target) =>
					callApi("POST", "/api/support/reports", user, {
						body: { ...target, reason: "Trying ids one by one" },
					})
				)
			);
			expect(reported.map((r) => r.status)).toEqual([404, 404]);
		}
		expect((await social("DELETE", `/posts/${post}`, outsider)).status).toBe(
			404
		);
		// The author who left can no longer write in it.
		const edit = await social("PATCH", `/posts/${leftPost}`, left, {
			content: "Changed from outside",
		});
		expect(edit.status).toBe(404);
	});

	test("a moderator outside the guild reads it, and does not answer", async () => {
		for (const [method, path, body] of writes()) {
			// biome-ignore lint/performance/noAwaitInLoops: one write after another
			const res = await social(method, path, mod, body);
			expect([path, res.status]).toEqual([path, 403]);
		}
	});

	test("members like, answer, follow and report it", async () => {
		for (const [method, path, body] of writes()) {
			// biome-ignore lint/performance/noAwaitInLoops: one write after another
			const res = await social(method, path, owner, body);
			expect([path, res.ok]).toEqual([path, true]);
		}
		const report = await callApi("POST", "/api/support/reports", owner, {
			body: { reason: "Not nice at all", targetId: post, type: "post" },
		});
		expect(report.status).toBe(201);
	});

	test("only members hear about it", async () => {
		// Mentioned in the post: the officer is told, the outsider is not.
		expect(await inboxOf(outsider)).toBe(0);
		expect(await inboxOf(officer)).toBeGreaterThan(0);
		// Left after commenting (and so following): new comments stay silent.
		const before = await NotificationModel.countDocuments({
			recipientId: new mongoose.Types.ObjectId(left.id),
		});
		await say(owner, post, `Hi @${left.steamId}`);
		expect(
			await NotificationModel.countDocuments({
				recipientId: new mongoose.Types.ObjectId(left.id),
			})
		).toBe(before);
	});
});

describe("jobs and staff", () => {
	test("the counter job repairs guild-only posts too", async () => {
		const read = () =>
			PostModel.findById(
				post,
				"commentCount likeCount",
				WITH_GUILD_ONLY
			).lean();
		const real = await read();
		await PostModel.updateOne(
			{ _id: post },
			{ $set: { commentCount: 99, likeCount: 99 } }
		);
		await reindexSocialCounters();
		expect(await read()).toEqual(real);
	});

	test("staff find it, remove it with a reason and restore it, all logged", async () => {
		const find = await social(
			"GET",
			`/staff/content?kind=post&author=${member.steamId}`,
			mod
		);
		expect(await find.text()).toContain(post);
		const act = (what: string) =>
			social("POST", `/staff/content/post/${post}/${what}`, mod, {
				reason: "Reported by a member",
			});
		expect((await act("remove")).status).toBe(200);
		expect((await social("GET", `/posts/${post}`, outsider)).status).toBe(404);
		const page = await call("GET", `/${guild.tag}/posts`, member);
		expect(await page.text()).not.toContain(post);
		const logged = () =>
			ServerLogModel.countDocuments({
				actorId: new mongoose.Types.ObjectId(mod.id),
				message: { $not: ADMIN_XP_LINE, $regex: new RegExp(post) },
			});
		expect(await logged()).toBe(1);
		expect((await act("restore")).status).toBe(200);
		expect(await logged()).toBe(2);
		expect((await social("GET", `/posts/${post}`, outsider)).status).toBe(404);
		expect((await social("GET", `/posts/${post}`, member)).status).toBe(200);
	});

	test("the data export of the author has it, also after leaving", async () => {
		const file: AccountExport = await buildAccountExport({
			createdAt: null,
			name: left.name,
			role: "user",
			steamId: left.steamId,
			userId: left.id,
		});
		expect(JSON.stringify(file.collections.social_posts?.rows)).toContain(
			`${SECRET} by someone who leaves`
		);
	});

	test("deleting the author's account deletes it, with their comments and likes", async () => {
		for (const user of [left, member]) {
			// biome-ignore lint/performance/noAwaitInLoops: one account after another
			const tally = await eraseAccount({
				steamId: user.steamId,
				userId: new mongoose.Types.ObjectId(user.id),
			});
			expect(tally.failed).toEqual([]);
			const authorId = new mongoose.Types.ObjectId(user.id);
			expect(await PostModel.collection.countDocuments({ authorId })).toBe(0);
			expect(await ReplyModel.collection.countDocuments({ authorId })).toBe(0);
			expect(
				await PostLikeModel.collection.countDocuments({ userId: authorId })
			).toBe(0);
		}
		// What others wrote under it went out of reach with the post.
		for (const user of [outsider, owner, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: one reader after another
			const res = await social("GET", `/posts/${post}/comments`, user);
			expect(res.status).toBe(404);
		}
		// Only the outsider's old post is left of what players wrote.
		expect(
			await PostModel.countDocuments({
				deleted: DELETED.visible,
				kind: "user",
			}).setOptions(WITH_GUILD_ONLY)
		).toBe(1);
	});
});

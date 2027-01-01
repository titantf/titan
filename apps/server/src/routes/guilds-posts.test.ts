// Guild posts over HTTP (issue #688): who may write, pin and remove a post on
// a guild page, the list with its pages and pinned post, what a guild-only
// post does not pay or announce, and what disbanding leaves behind. Who may
// read a guild-only post is in guilds-posts-privacy.test.ts.
import { describe, expect, spyOn, test } from "bun:test";
import type { GuildPostPage } from "@hype/contracts/guild-social";

import type { GuildFeedPost } from "../services/guilds/posts";
import {
	call,
	callApi,
	crew,
	db,
	errorCode,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const {
	BlockModel,
	DELETED,
	GuildEventModel,
	mongoose,
	NotificationModel,
	PostModel,
	WITH_GUILD_ONLY,
} = db;

registerGuildTestDb();

type Page = GuildPostPage<GuildFeedPost>;

const list = async (tag: string, user: TestUser | null, query = "") => {
	const res = await call("GET", `/${tag}/posts${query}`, user);
	expect(res.status).toBe(200);
	return (await res.json()) as Page;
};

const texts = (page: Page) => page.items.map((p) => p.message);

async function write(
	tag: string,
	user: TestUser,
	content: string,
	guildOnly = true
): Promise<GuildFeedPost> {
	const res = await call("POST", `/${tag}/posts`, user, {
		body: { content, guildOnly },
	});
	expect(res.status).toBe(201);
	return ((await res.json()) as { post: GuildFeedPost }).post;
}

const row = (id: string) =>
	PostModel.findById(id, null, WITH_GUILD_ONLY).lean();

const pin = (tag: string, user: TestUser, id: string, pinned = true) =>
	call("PUT", `/${tag}/posts/${id}/pin`, user, { body: { pinned } });

const remove = (tag: string, user: TestUser, id: string) =>
	call("DELETE", `/${tag}/posts/${id}`, user);

/** A comment on a post, which tells the post's author. */
async function commentOn(user: TestUser, id: string, content: string) {
	const res = await callApi("POST", `/api/social/posts/${id}/comments`, user, {
		body: { content },
	});
	expect(res.status).toBe(201);
}

/** Notifications about a post in everybody's inbox. */
const notices = (id: string) =>
	NotificationModel.countDocuments({ "payload.postId": id });

describe("writing", () => {
	test("members post for the guild or for everyone; others are refused", async () => {
		const { guild, member, officer } = await crew();
		const outsider = await makeUser();
		const inside = await write(guild.tag, member, "Practice at eight");
		expect(inside.guild).toMatchObject({
			only: true,
			pinned: false,
			tag: guild.tag,
		});
		expect(inside.author?.steamId).toBe(member.steamId);
		const open = await write(guild.tag, officer, "We are recruiting", false);
		expect(open.guild).toMatchObject({ only: false, tag: guild.tag });

		const body = { content: "Let me in", guildOnly: false };
		const refused = await call("POST", `/${guild.tag}/posts`, outsider, {
			body,
		});
		expect(refused.status).toBe(403);
		expect(await errorCode(refused)).toBe("NOT_A_MEMBER");
		expect(
			(await call("POST", `/${guild.tag}/posts`, null, { body })).status
		).toBe(401);
		// Who may read it is never guessed.
		const unsaid = await call("POST", `/${guild.tag}/posts`, member, {
			body: { content: "For whom?" },
		});
		expect(unsaid.status).toBe(400);
	});

	test("the same text twice in a day is refused, across feed and guild", async () => {
		const { guild, member } = await crew();
		await write(guild.tag, member, "Only once");
		const again = await call("POST", `/${guild.tag}/posts`, member, {
			body: { content: "Only once", guildOnly: false },
		});
		expect(again.status).toBe(409);
		expect(await errorCode(again)).toBe("DUPLICATE_POST");
	});

	test("a guild-only post, its comments and likes pay no daily task", async () => {
		const { guild, member, officer } = await crew();
		const post = async (content: string, guildOnly: boolean) => {
			const res = await call("POST", `/${guild.tag}/posts`, member, {
				body: { content, guildOnly },
			});
			return (await res.json()) as { post: GuildFeedPost; reward: unknown };
		};
		const inside = await post("No gems here", true);
		expect(inside.reward).toBeNull();
		const { id } = inside.post;
		const comment = await callApi(
			"POST",
			`/api/social/posts/${id}/comments`,
			officer,
			{ body: { content: "None at all" } }
		);
		expect(comment.status).toBe(201);
		expect(((await comment.json()) as { reward: unknown }).reward).toBeNull();
		const like = await callApi("PUT", `/api/social/posts/${id}/like`, officer, {
			body: { liked: true },
		});
		expect(like.status).toBe(200);
		expect(await like.json()).toMatchObject({ likeCount: 1, liked: true });
		// Each task is still open: the same actions on a public post pay.
		const open = await post("Gems here", false);
		expect(open.reward).toMatchObject({ task: "post" });
		const paid = await callApi(
			"POST",
			`/api/social/posts/${open.post.id}/comments`,
			officer,
			{ body: { content: "Nice" } }
		);
		expect(((await paid.json()) as { reward: unknown }).reward).not.toBeNull();
	});
});

describe("the list", () => {
	test("pages newest first, with the pinned post once, on the first page", async () => {
		const { guild, member, owner } = await crew();
		const ids: string[] = [];
		for (const n of [1, 2, 3, 4]) {
			// biome-ignore lint/performance/noAwaitInLoops: the order is the test
			ids.push((await write(guild.tag, member, `Post ${n}`)).id);
		}
		expect((await pin(guild.tag, owner, ids[1] ?? "")).status).toBe(200);
		const first = await list(guild.tag, member, "?limit=2");
		expect(first.pinned?.message).toBe("Post 2");
		expect(first.pinned?.guild?.pinned).toBe(true);
		expect(texts(first)).toEqual(["Post 4", "Post 3"]);
		expect(first.viewer.canPost).toBe(true);
		const next = await list(
			guild.tag,
			member,
			`?limit=2&cursor=${first.nextCursor}`
		);
		expect(next.pinned).toBeNull();
		expect(texts(next)).toEqual(["Post 1"]);
		expect(next.nextCursor).toBeNull();
	});

	test("leaves out a player the reader blocked, pinned or not", async () => {
		const { guild, member, officer, owner } = await crew();
		const pinned = await write(guild.tag, member, "Pinned by the owner");
		await write(guild.tag, member, "One more");
		await write(guild.tag, officer, "By the officer");
		expect((await pin(guild.tag, owner, pinned.id)).status).toBe(200);
		await BlockModel.create({
			blockedId: new mongoose.Types.ObjectId(member.id),
			blockerId: new mongoose.Types.ObjectId(officer.id),
		});
		const mine = await list(guild.tag, officer);
		expect(mine.pinned).toBeNull();
		expect(texts(mine)).toEqual(["By the officer"]);
		// The block is the officer's own: everyone else reads on.
		const theirs = await list(guild.tag, owner);
		expect(theirs.pinned?.id).toBe(pinned.id);
		expect(texts(theirs)).toEqual(["By the officer", "One more"]);
	});

	test("each reader gets the rights of their rank", async () => {
		const { guild, member, officer, owner } = await crew();
		await write(guild.tag, officer, "By the officer", false);
		await write(guild.tag, member, "By the member", false);
		const rights = async (user: TestUser | null) =>
			(await list(guild.tag, user)).items.map((p) => [
				p.canPin,
				p.canRemove,
				p.canDelete,
			]);
		// Newest first: the member's post, then the officer's.
		expect(await rights(owner)).toEqual([
			[true, true, false],
			[true, true, false],
		]);
		expect(await rights(officer)).toEqual([
			[true, true, false],
			[true, false, true],
		]);
		expect(await rights(member)).toEqual([
			[false, false, true],
			[false, false, false],
		]);
		expect(await rights(null)).toEqual([
			[false, false, false],
			[false, false, false],
		]);
	});
});

describe("pinning", () => {
	test("two officers at once leave one pinned post", async () => {
		const { guild, member, officer, owner } = await crew();
		const a = await write(guild.tag, member, "The officer's choice");
		const b = await write(guild.tag, member, "The owner's choice");
		const original = PostModel.updateMany as unknown as (
			...args: unknown[]
		) => unknown;
		let other = 0;
		// The owner's whole request, after the officer's transaction has begun.
		const afterOther = async (...args: unknown[]) => {
			if (other === 0) {
				other = -1;
				other = (await pin(guild.tag, owner, b.id)).status;
			}
			return await original.apply(PostModel, args);
		};
		const spy = spyOn(PostModel, "updateMany");
		spy.mockImplementation(afterOther as never);
		try {
			expect((await pin(guild.tag, officer, a.id)).status).toBe(200);
			expect(other).toBe(200);
		} finally {
			spy.mockRestore();
		}
		// The officer's was saved last.
		expect((await row(a.id))?.guildPinnedAt).toBeInstanceOf(Date);
		expect((await row(b.id))?.guildPinnedAt).toBeUndefined();
	});

	test("officers and the owner pin; one post at a time", async () => {
		const { guild, member, officer } = await crew();
		const a = await write(guild.tag, member, "First");
		const b = await write(guild.tag, member, "Second");
		const refused = await pin(guild.tag, member, a.id);
		expect(refused.status).toBe(403);
		expect(await errorCode(refused)).toBe("GUILD_RANK_TOO_LOW");
		expect((await pin(guild.tag, officer, a.id)).status).toBe(200);
		expect((await pin(guild.tag, officer, b.id)).status).toBe(200);
		expect((await row(a.id))?.guildPinnedAt).toBeUndefined();
		expect((await list(guild.tag, member)).pinned?.id).toBe(b.id);
		expect((await pin(guild.tag, officer, b.id, false)).status).toBe(200);
		expect((await list(guild.tag, member)).pinned).toBeNull();
	});

	test("an officer of one guild has no say in another", async () => {
		const here = await crew();
		const there = await crew();
		const post = await write(there.guild.tag, there.member, "Not yours", false);
		expect((await pin(here.guild.tag, here.owner, post.id)).status).toBe(404);
		expect((await remove(here.guild.tag, here.owner, post.id)).status).toBe(
			404
		);
		expect((await pin(there.guild.tag, here.owner, post.id)).status).toBe(403);
		expect((await remove(there.guild.tag, here.owner, post.id)).status).toBe(
			403
		);
		expect((await row(post.id))?.deleted).toBe(DELETED.visible);
	});
});

describe("removing", () => {
	test("officers remove members' posts, the owner everyone's, with a log line", async () => {
		const { guild, member, officer, owner } = await crew();
		const byMember = await write(guild.tag, member, "Spam");
		const byOfficer = await write(guild.tag, officer, "Officer talk");
		const byOwner = await write(guild.tag, owner, "Owner talk");
		expect((await remove(guild.tag, member, byOfficer.id)).status).toBe(403);
		expect((await remove(guild.tag, officer, byOwner.id)).status).toBe(403);
		expect((await remove(guild.tag, officer, byMember.id)).status).toBe(200);
		expect((await remove(guild.tag, owner, byOfficer.id)).status).toBe(200);

		const gone = await row(byMember.id);
		expect(gone).toMatchObject({
			deleted: DELETED.admin,
			deletedReason: "Removed by an Officer",
			message: "Spam",
		});
		expect(String(gone?.deletedById)).toBe(officer.id);
		expect(texts(await list(guild.tag, member))).toEqual(["Owner talk"]);
		expect((await remove(guild.tag, officer, byMember.id)).status).toBe(404);

		const lines = await GuildEventModel.find({
			guildId: guild.id,
			kind: "post_removed",
		})
			.sort("_id")
			.lean();
		expect(lines.map((l) => [String(l.byId), String(l.userId)])).toEqual([
			[officer.id, member.id],
			[owner.id, officer.id],
		]);
		const seen = async (user: TestUser | null) => {
			const res = await call("GET", `/${guild.tag}/activity`, user);
			const { items } = (await res.json()) as { items: { kind: string }[] };
			return items.filter((i) => i.kind === "post_removed").length;
		};
		expect(await seen(member)).toBe(2);
		expect(await seen(null)).toBe(0);
	});

	test("takes the notifications about the post out of the inboxes", async () => {
		const { guild, member, officer } = await crew();
		const post = await write(guild.tag, member, "Soon gone");
		const other = await write(guild.tag, member, "Here to stay");
		await commentOn(officer, post.id, "About the first");
		await commentOn(officer, other.id, "About the second");
		expect(await notices(post.id)).toBe(1);
		expect((await remove(guild.tag, officer, post.id)).status).toBe(200);
		expect(await notices(post.id)).toBe(0);
		expect(await notices(other.id)).toBe(1);
	});

	test("takes the post off the home feed's pins, also once staff restore it", async () => {
		const { guild, member, officer } = await crew();
		const admin = await makeUser({ role: "admin" });
		const post = await write(guild.tag, member, "Pinned to home", false);
		const staff = "/api/social/staff";
		const pinned = await callApi(
			"PUT",
			`${staff}/posts/${post.id}/pin`,
			admin,
			{ body: { pinned: true } }
		);
		expect(pinned.status).toBe(200);
		expect((await row(post.id))?.homePinnedAt).toBeInstanceOf(Date);
		expect((await remove(guild.tag, officer, post.id)).status).toBe(200);
		const restored = await callApi(
			"POST",
			`${staff}/content/post/${post.id}/restore`,
			admin,
			{ body: { reason: "Nothing wrong with it" } }
		);
		expect(restored.status).toBe(200);
		const back = await row(post.id);
		expect(back?.deleted).toBe(DELETED.visible);
		expect(back?.homePinnedAt).toBeUndefined();
		expect(back?.homePinnedById).toBeUndefined();
	});

	test("the post of a member who left can still be removed by an officer", async () => {
		const { guild, member, officer } = await crew();
		const post = await write(guild.tag, member, "Goodbye", false);
		expect((await call("POST", `/${guild.tag}/leave`, member)).status).toBe(
			200
		);
		expect((await remove(guild.tag, officer, post.id)).status).toBe(200);
	});
});

describe("disbanding", () => {
	const setup = async () => {
		const { guild, member, owner } = await crew();
		const inside = await write(guild.tag, member, `Secret of ${guild.tag}`);
		const open = await write(guild.tag, member, `News of ${guild.tag}`, false);
		expect((await pin(guild.tag, owner, open.id)).status).toBe(200);
		return { guild, inside, member, open, owner };
	};

	const check = async (
		{ inside, member, open }: Awaited<ReturnType<typeof setup>>,
		byId: string
	) => {
		const hidden = await row(inside.id);
		expect(hidden).toMatchObject({
			deleted: DELETED.admin,
			deletedReason: "The guild was disbanded",
		});
		expect(String(hidden?.deletedById)).toBe(byId);
		const gone = await callApi("GET", `/api/social/posts/${inside.id}`, member);
		expect(gone.status).toBe(404);
		// The public one is its author's own post again.
		const kept = await row(open.id);
		expect(kept?.deleted).toBe(DELETED.visible);
		expect(kept?.guildId).toBeUndefined();
		expect(kept?.guildPinnedAt).toBeUndefined();
		const res = await callApi("GET", `/api/social/posts/${open.id}`, null);
		expect(res.status).toBe(200);
		expect(
			((await res.json()) as { post: GuildFeedPost }).post.guild
		).toBeNull();
	};

	test("by the owner: guild-only posts are removed, public ones stay", async () => {
		const made = await setup();
		const res = await call("DELETE", `/${made.guild.tag}`, made.owner);
		expect(res.status).toBe(200);
		await check(made, made.owner.id);
	});

	test("takes the notifications about removed posts along", async () => {
		const { guild, member, officer, owner } = await crew();
		const inside = await write(guild.tag, member, "For us alone");
		const open = await write(guild.tag, member, "For the world", false);
		await commentOn(officer, inside.id, "Our secret");
		await commentOn(officer, open.id, "Our news");
		expect(await notices(inside.id)).toBe(1);
		const res = await call("DELETE", `/${guild.tag}`, owner);
		expect(res.status).toBe(200);
		expect(await notices(inside.id)).toBe(0);
		expect(await notices(open.id)).toBe(1);
	});

	test("by staff: the same", async () => {
		const made = await setup();
		const admin = await makeUser({ role: "admin" });
		const res = await call("DELETE", `/admin/${made.guild.id}`, admin, {
			body: { reason: "Breaks the rules" },
		});
		expect(res.status).toBe(200);
		await check(made, admin.id);
	});
});

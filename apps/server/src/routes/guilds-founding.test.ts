// The "new guild" post in the main feed (issue #688): one per guild, only for
// a guild that was really created, quiet for a week after the last one, and
// gone with the guild.
import { describe, expect, test } from "bun:test";

import type { FeedPost } from "../services/social/posts";
import {
	call,
	callApi,
	createGuild,
	db,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const { DELETED, GuildModel, mongoose, NotificationModel, PostModel } = db;

registerGuildTestDb();

const rowsOf = (guildId: string) =>
	PostModel.find({ kind: "guild_founded", refId: guildId }).lean();

/** The guild's founding post as a visitor gets it from the feed. */
async function inFeed(guildId: string) {
	const res = await callApi("GET", "/api/social/feed?limit=50", null);
	expect(res.status).toBe(200);
	const { items } = (await res.json()) as { items: FeedPost[] };
	const ids = new Set((await rowsOf(guildId)).map((r) => String(r._id)));
	return items.filter((p) => ids.has(p.id));
}

const disband = async (tag: string, owner: TestUser) =>
	expect((await call("DELETE", `/${tag}`, owner)).status).toBe(200);

describe("the founding post", () => {
	test("names the founder and the guild, for everyone", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		const [post, ...more] = await inFeed(guild.id);
		expect(more).toEqual([]);
		expect(post?.author?.steamId).toBe(owner.steamId);
		expect(post?.event).toMatchObject({
			href: `/guilds/${guild.tag}`,
			title: `${owner.name} founded a new guild`,
		});
		expect(post?.event?.subtitle).toStartWith(`[${guild.tag}] Squad`);
		// The feed's post, not one of the guild's own page.
		expect(post?.guild).toBeNull();
		const page = await call("GET", `/${guild.tag}/posts`, owner);
		expect(((await page.json()) as { items: unknown[] }).items).toEqual([]);
	});

	test("a guild that was not created has none", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		const count = () => PostModel.countDocuments({ kind: "guild_founded" });
		const before = await count();
		const other = await makeUser();
		const body = { color: "#3b82f6", emblem: "shield", joinMode: "open" };
		const taken = await call("POST", "/", other, {
			body: { ...body, name: "Another name", tag: guild.tag },
		});
		expect(taken.status).toBe(409);
		const second = await call("POST", "/", owner, {
			body: { ...body, name: "A second one", tag: "SECND" },
		});
		expect(second.status).toBe(409);
		expect(await count()).toBe(before);
	});

	test("goes with the guild, and is not repeated within a week", async () => {
		const owner = await makeUser();
		const first = await createGuild(owner);
		await disband(first.tag, owner);
		expect(await inFeed(first.id)).toEqual([]);
		const [gone] = await rowsOf(first.id);
		expect(gone).toMatchObject({
			deleted: DELETED.admin,
			deletedReason: "The guild was disbanded",
		});
		const direct = await callApi(
			"GET",
			`/api/social/posts/${String(gone?._id)}`,
			null
		);
		expect(await direct.text()).not.toContain(first.tag);

		const again = await createGuild(owner);
		expect(await rowsOf(again.id)).toEqual([]);
		await disband(again.tag, owner);

		// A week later it is news again.
		await PostModel.collection.updateOne(
			{ _id: gone?._id },
			{ $set: { createdAt: new Date(Date.now() - 8 * 86_400_000) } }
		);
		const later = await createGuild(owner);
		expect((await inFeed(later.id)).length).toBe(1);
	});

	test("takes the notifications about it along", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		const [post] = await rowsOf(guild.id);
		const postId = String(post?._id);
		await NotificationModel.create({
			payload: { postId },
			recipientId: owner.id,
			title: "New Comment",
			type: "social.comment",
		});
		await disband(guild.tag, owner);
		expect(
			await NotificationModel.countDocuments({ "payload.postId": postId })
		).toBe(0);
	});

	test("takes the new name when staff rename the guild", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		const mod = await makeUser({ role: "mod" });
		const res = await call("PATCH", `/admin/${guild.id}`, mod, {
			body: { name: "Quiet Harbour", reason: "Bad name", tag: "QUIET" },
		});
		expect(res.status).toBe(200);
		const [post] = await inFeed(guild.id);
		expect(post?.event).toMatchObject({
			href: "/guilds/QUIET",
			subtitle: "[QUIET] Quiet Harbour",
		});
		// The new name is news too, without the old one.
		const renamed = await PostModel.find({ kind: "guild_renamed" }).lean();
		expect(renamed.map(({ payload }) => payload)).toMatchObject([
			{ name: "Quiet Harbour", tag: "QUIET" },
		]);
		expect(JSON.stringify(renamed)).not.toContain(guild.tag);
	});

	test("staff can remove it like any post, and the guild stays", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		const mod = await makeUser({ role: "mod" });
		const [post] = await inFeed(guild.id);
		const res = await callApi("DELETE", `/api/social/posts/${post?.id}`, mod);
		expect(res.status).toBe(200);
		expect(await inFeed(guild.id)).toEqual([]);
		expect(
			await GuildModel.exists({ _id: new mongoose.Types.ObjectId(guild.id) })
		).not.toBeNull();
	});
});

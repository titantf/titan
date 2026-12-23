// GET /api/social/counts (#1567): the real numbers of the posts and comments
// asked for, and nothing about one the reader may not read.
import { describe, expect, test } from "bun:test";
import { POST_COUNTS_MAX } from "@hype/contracts/social-limits";

import type { PostCounts } from "../../services/social/live-counts";
import {
	callApi,
	crew,
	db,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "../guilds-test-kit";

const { BlockModel, mongoose, PostModel, ReplyModel } = db;

registerGuildTestDb();

async function post(
	by: TestUser,
	extra: Record<string, unknown> = {}
): Promise<string> {
	const doc = await PostModel.create({
		authorId: by.id,
		authorSteamId: by.steamId,
		commentCount: 2,
		kind: "user",
		likeCount: 5,
		message: "A post",
		...extra,
	});
	return String(doc._id);
}

async function reply(
	by: TestUser,
	postId: string,
	extra: Record<string, unknown> = {}
): Promise<string> {
	const doc = await ReplyModel.create({
		authorId: by.id,
		authorSteamId: by.steamId,
		commentCount: 1,
		likeCount: 3,
		message: "A comment",
		postId,
		...extra,
	});
	return String(doc._id);
}

async function read(
	user: TestUser | null,
	ids: readonly string[]
): Promise<Record<string, [likes: number, comments: number]>> {
	const res = await callApi(
		"GET",
		`/api/social/counts?ids=${ids.join(",")}`,
		user
	);
	expect(res.status).toBe(200);
	const { items } = (await res.json()) as { items: PostCounts[] };
	return Object.fromEntries(
		items.map((item) => [item.id, [item.likeCount, item.commentCount]])
	);
}

describe("GET /api/social/counts", () => {
	test("the numbers of a post and a comment, signed out too", async () => {
		const author = await makeUser();
		const id = await post(author);
		const under = await reply(author, id);
		const missing = String(new mongoose.Types.ObjectId());
		expect(await read(null, [id, under, missing, id])).toEqual({
			[id]: [5, 2],
			[under]: [3, 1],
		});
		expect(await read(null, [])).toEqual({});
	});

	test("a guild-only post and its comments: members and moderators alone", async () => {
		const { guild, member, owner } = await crew();
		const id = await post(owner, { guildId: guild.id, guildOnly: true });
		const under = await reply(member, id);
		const ids = [id, under];
		const all = { [id]: [5, 2], [under]: [3, 1] };
		expect(await read(member, ids)).toEqual(all as never);
		expect(await read(await makeUser({ role: "mod" }), ids)).toEqual(
			all as never
		);
		expect(await read(await makeUser(), ids)).toEqual({});
		expect(await read(null, ids)).toEqual({});
	});

	test("nothing of a player the reader blocked, nor under their post", async () => {
		const [reader, blocked, other] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(),
		]);
		await BlockModel.create({ blockedId: blocked.id, blockerId: reader.id });
		const theirs = await post(blocked);
		const under = await reply(other, theirs);
		const fine = await post(other);
		const answer = await reply(blocked, fine);
		const ids = [theirs, under, fine, answer];
		expect(Object.keys(await read(reader, ids))).toEqual([fine]);
		expect(Object.keys(await read(other, ids)).sort()).toEqual([...ids].sort());
	});

	test("nothing of a removed post, what is under it, or a guestbook post", async () => {
		const author = await makeUser();
		const removed = await post(author, { deleted: 1 });
		const under = await reply(author, removed);
		const guestbook = await post(author, { guestbookOfId: author.id });
		const signed = await reply(author, guestbook);
		const open = await post(author);
		const gone = await reply(author, open, { deleted: 1 });
		expect(
			await read(author, [removed, under, guestbook, signed, gone])
		).toEqual({});
	});

	test("refuses too many ids and what is not an id", async () => {
		const id = String(new mongoose.Types.ObjectId());
		for (const ids of [
			Array.from({ length: POST_COUNTS_MAX + 1 }, () => id).join(","),
			"abc",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			const res = await callApi("GET", `/api/social/counts?ids=${ids}`, null);
			expect(res.status).toBe(400);
		}
	});
});

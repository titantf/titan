// Reactions on activity posts and comments (#6345) over HTTP: only where the
// author switched them on, never across a block, for a guild-only post its
// members alone, and one notice a day. An emoji is one, like an emote (#6344).
import { describe, expect, test } from "bun:test";
import { REACTION_KINDS_MAX, REACTION_OWN_MAX } from "@hype/contracts/emoji";
import type { ReactionGroup } from "@hype/contracts/forum";
import type { SocialReactionResponse } from "@hype/contracts/reactions";

import {
	callApi,
	crew,
	db,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "../guilds-test-kit";

const {
	BlockModel,
	EmoteModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	PostModel,
	PostReactionModel,
	ReplyModel,
} = db;

registerGuildTestDb();

const THUMB = "👍";

async function post(by: TestUser, extra: Record<string, unknown> = {}) {
	const doc = await PostModel.create({
		allowReactions: true,
		authorId: by.id,
		authorSteamId: by.steamId,
		kind: "user",
		message: "A post",
		...extra,
	});
	return String(doc._id);
}

async function reply(by: TestUser, postId: string) {
	const doc = await ReplyModel.create({
		authorId: by.id,
		authorSteamId: by.steamId,
		message: "A comment",
		postId,
	});
	return String(doc._id);
}

const react = (
	user: TestUser | null,
	path: string,
	{ emoteId = THUMB, reacted = true } = {}
) =>
	callApi("PUT", `/api/social/${path}/reactions`, user, {
		body: { emoteId, reacted },
	});

const answerOf = async (res: Response) => {
	expect(res.status).toBe(200);
	return (await res.json()) as SocialReactionResponse;
};

const short = (groups: readonly ReactionGroup[] | undefined) =>
	groups?.map((g) => [g.emote.id, g.count, g.mine]);

const statusAndCode = async (res: Response) => [
	res.status,
	((await res.json()) as { error?: { code?: string } }).error?.code,
];

async function readPost(id: string, user: TestUser | null) {
	const res = await callApi("GET", `/api/social/posts/${id}`, user);
	expect(res.status).toBe(200);
	return (
		(await res.json()) as {
			post: { allowReactions: boolean; reactions: ReactionGroup[] };
		}
	).post;
}

const heard = (user: TestUser) =>
	NotificationModel.find({
		recipientId: user.id,
		type: "social.reaction",
	}).lean();

describe("reactions on a post", () => {
	test("an emoji and an emote: counted, mine, taken back, no gems", async () => {
		const [author, fan] = await Promise.all([makeUser(), makeUser()]);
		const emote = await EmoteModel.create({
			creatorId: author.id,
			image: "/emotes/smile.png",
			name: "smile",
			steamId: author.steamId,
		});
		const id = await post(author);
		const path = `posts/${id}`;
		await answerOf(await react(fan, path));
		// Sent again: nothing changes.
		await answerOf(await react(fan, path));
		await answerOf(await react(author, path));
		const last = await answerOf(
			await react(fan, path, { emoteId: String(emote._id) })
		);
		expect(short(last.reactions)).toEqual([
			[THUMB, 2, true],
			[String(emote._id), 1, true],
		]);
		expect(last.reactions[0]?.emote).toMatchObject({ image: "", name: THUMB });
		expect(last.reactions[0]?.reactors).toHaveLength(2);
		expect(short((await readPost(id, null)).reactions)).toEqual([
			[THUMB, 2, false],
			[String(emote._id), 1, false],
		]);
		const row = await PostModel.findById(id).lean();
		expect([row?.reactionCount, row?.likeCount ?? 0]).toEqual([3, 0]);

		const off = await answerOf(await react(fan, path, { reacted: false }));
		expect(off.reacted).toBe(false);
		await answerOf(await react(fan, path, { reacted: false }));
		expect((await PostModel.findById(id).lean())?.reactionCount).toBe(2);
		expect(await LedgerEntryModel.countDocuments({ userId: fan.id })).toBe(0);
	});

	test("an emote that was deleted since: taken back, not added again", async () => {
		const [author, fan] = await Promise.all([makeUser(), makeUser()]);
		const emote = await EmoteModel.create({
			creatorId: author.id,
			image: "/emotes/gone.png",
			name: "gone",
			steamId: author.steamId,
		});
		const emoteId = String(emote._id);
		const id = await post(author);
		const path = `posts/${id}`;
		await answerOf(await react(fan, path, { emoteId }));
		await EmoteModel.deleteOne({ _id: emote._id });
		const off = await answerOf(
			await react(fan, path, { emoteId, reacted: false })
		);
		expect(off).toEqual({ reacted: false, reactions: [] });
		expect(await PostReactionModel.countDocuments({ postId: id })).toBe(0);
		expect((await PostModel.findById(id).lean())?.reactionCount).toBe(0);
		expect((await react(fan, path, { emoteId })).status).toBe(400);
	});

	test("only a real emoji or an emote that is there", async () => {
		const [author, fan] = await Promise.all([makeUser(), makeUser()]);
		const path = `posts/${await post(author)}`;
		const bad = ["", "a", "1", "👍👍", "👍 ", "<b>", "❤", "❤️"];
		for (const emoteId of [...bad, String(new mongoose.Types.ObjectId())]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			const res = await react(fan, path, { emoteId });
			expect([emoteId, res.status]).toEqual([emoteId, 400]);
		}
		for (const emoteId of ["❤️‍🔥", "👍🏽", "🇵🇱", "👨‍👩‍👧"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await answerOf(await react(fan, path, { emoteId }));
		}
		expect((await react(null, path)).status).toBe(401);
	});

	test("a full post takes no new kind, but more of those it has", async () => {
		const [author, fan] = await Promise.all([makeUser(), makeUser()]);
		const id = await post(author);
		await PostReactionModel.insertMany(
			Array.from({ length: REACTION_KINDS_MAX - 1 }, () => ({
				emoteId: new mongoose.Types.ObjectId(),
				postId: id,
				userId: author.id,
			}))
		);
		const third = await makeUser();
		await answerOf(await react(third, `posts/${id}`));
		expect(
			await statusAndCode(await react(fan, `posts/${id}`, { emoteId: "🔥" }))
		).toEqual([409, "TOO_MANY_REACTIONS"]);
		await answerOf(await react(fan, `posts/${id}`));
	});

	test("one player adds five different ones, then takes one back", async () => {
		const [author, fan] = await Promise.all([makeUser(), makeUser()]);
		const path = `posts/${await post(author)}`;
		const all = [THUMB, "🔥", "😂", "😮", "👏", "🎉"];
		for (const emoteId of all.slice(0, REACTION_OWN_MAX)) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await answerOf(await react(fan, path, { emoteId }));
		}
		const sixth = { emoteId: all[REACTION_OWN_MAX] };
		expect(await statusAndCode(await react(fan, path, sixth))).toEqual([
			409,
			"TOO_MANY_REACTIONS",
		]);
		await answerOf(await react(fan, path, { reacted: false }));
		await answerOf(await react(fan, path, sixth));
	});

	test("the author is told once a day, never of their own", async () => {
		const [author, fan] = await Promise.all([makeUser(), makeUser()]);
		const path = `posts/${await post(author)}`;
		await react(author, path);
		expect(await heard(author)).toEqual([]);
		await react(fan, path);
		await react(fan, path, { emoteId: "🔥" });
		await react(fan, path, { reacted: false });
		await react(fan, path);
		const notes = await heard(author);
		expect(notes).toHaveLength(1);
		expect(notes[0]?.message).toEndWith('reacted to your post: "A post"');
		expect(notes[0]?.payload).toMatchObject({
			href: `/activity/${path.slice("posts/".length)}`,
		});
	});

	test("not across a block, either way; taking one back still works", async () => {
		const [author, fan] = await Promise.all([makeUser(), makeUser()]);
		const path = `posts/${await post(author)}`;
		await answerOf(await react(fan, path));
		for (const [blockedId, blockerId] of [
			[fan.id, author.id],
			[author.id, fan.id],
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one block after another
			await BlockModel.deleteMany({});
			await BlockModel.create({ blockedId, blockerId });
			expect(
				await statusAndCode(await react(fan, path, { emoteId: "🔥" }))
			).toEqual([403, "BLOCKED"]);
		}
		await BlockModel.deleteMany({});
		await BlockModel.create({ blockedId: fan.id, blockerId: author.id });
		await answerOf(await react(fan, path, { reacted: false }));
	});

	test("a guild-only post: its members alone", async () => {
		const { guild, member, owner } = await crew();
		const id = await post(owner, { guildId: guild.id, guildOnly: true });
		await answerOf(await react(member, `posts/${id}`));
		expect((await react(await makeUser(), `posts/${id}`)).status).toBe(404);
		const mod = await makeUser({ role: "mod" });
		expect((await react(mod, `posts/${id}`)).status).toBe(403);
		expect(await PostReactionModel.countDocuments({ postId: id })).toBe(1);
	});
});

describe("the author's switch", () => {
	test("off by default; off again hides them, on brings them back", async () => {
		const [author, fan] = await Promise.all([makeUser(), makeUser()]);
		const made = await callApi("POST", "/api/social/posts", author, {
			body: { content: "plain" },
		});
		expect(made.status).toBeLessThan(300);
		const row = await PostModel.findOne({ authorId: author.id }).lean();
		expect(row?.allowReactions).toBeUndefined();
		const id = String(row?._id);
		const under = await reply(author, id);
		const both = [`posts/${id}`, `comments/${under}`];
		const refuse = async () => {
			for (const path of both) {
				// biome-ignore lint/performance/noAwaitInLoops: one after the other
				expect(await statusAndCode(await react(fan, path))).toEqual([
					403,
					"REACTIONS_OFF",
				]);
			}
			expect(await readPost(id, fan)).toMatchObject({
				allowReactions: false,
				reactions: [],
			});
		};
		const turn = async (allowReactions: boolean, by = author) => {
			const res = await callApi(
				"PATCH",
				`/api/social/posts/${id}/options`,
				by,
				{ body: { allowReactions } }
			);
			return res.status;
		};
		await refuse();
		expect(await turn(true, fan)).toBe(403);
		expect(await turn(true)).toBe(200);
		for (const path of both) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			await answerOf(await react(fan, path));
		}
		expect(await turn(false)).toBe(200);
		await refuse();
		expect(await turn(true)).toBe(200);
		expect(short((await readPost(id, fan)).reactions)).toEqual([
			[THUMB, 1, true],
		]);
	});

	test("a post written with it on, and news never", async () => {
		const [author, fan] = await Promise.all([makeUser(), makeUser()]);
		await callApi("POST", "/api/social/posts", author, {
			body: { allowReactions: true, content: "react away" },
		});
		const row = await PostModel.findOne({ authorId: author.id }).lean();
		expect(row?.allowReactions).toBe(true);
		const news = await post(author, { kind: "news" });
		expect((await react(fan, `posts/${news}`)).status).toBeGreaterThan(400);
	});
});

describe("reactions on a comment", () => {
	test("follow the post: shown in the list and the live counts", async () => {
		const [author, writer, fan] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(),
		]);
		const id = await post(author);
		const under = await reply(writer, id);
		await answerOf(await react(fan, `comments/${under}`));
		const list = await callApi("GET", `/api/social/posts/${id}/comments`, fan);
		const { items } = (await list.json()) as {
			items: {
				allowReactions: boolean;
				id: string;
				reactions: ReactionGroup[];
			}[];
		};
		expect(items.map((c) => [c.allowReactions, short(c.reactions)])).toEqual([
			[true, [[THUMB, 1, true]]],
		]);
		const [note] = await heard(writer);
		expect(note?.payload).toMatchObject({
			href: `/activity/${id}#comment-${under}`,
		});
		const plain = await post(author, { allowReactions: false });
		const counts = await callApi(
			"GET",
			`/api/social/counts?ids=${id},${under},${plain}`,
			fan
		);
		const read = (await counts.json()) as {
			items: { id: string; reactions?: ReactionGroup[] }[];
		};
		expect(
			Object.fromEntries(read.items.map((i) => [i.id, short(i.reactions)]))
		).toEqual({ [id]: [], [plain]: undefined, [under]: [[THUMB, 1, true]] });
	});
});

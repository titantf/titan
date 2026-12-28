// Forum search (#1234) against the local replica set (throwaway db).
// Run: cd apps/server && bun test src/services/forum/search.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	BlockModel,
	createDb,
	ForumCategoryModel,
	ForumCommentModel,
	ForumThreadModel,
	mongoose,
	ProfileModel,
	UserModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { createComment } from "./comments";
import { listThreads } from "./feeds";
import {
	excerptAround,
	rankHits,
	SEARCH_CANDIDATES,
	searchOffset,
} from "./search";
import type { Viewer } from "./shared";
import { staffUpdateThread } from "./staff-actions";
import { createThread } from "./threads";

let seq = 0;
async function makeUser(
	role = "user"
): Promise<Viewer & { steamId: string; name: string }> {
	seq += 1;
	const steamId = String(76_561_198_200_000_000n + BigInt(seq));
	const name = `searcher${seq}`;
	const userId = new mongoose.Types.ObjectId();
	await UserModel.create({
		_id: userId,
		email: `${steamId}@steam.invalid`,
		name,
		role,
		steamId,
	});
	await ProfileModel.create({ name, steamId, userId });
	return { id: String(userId), name, role, steamId };
}

const ids = (items: { id: string }[]) => items.map((t) => t.id);
const DAY_MS = 86_400_000;

describe("search helpers", () => {
	test("excerptAround keeps the words around the match", () => {
		const text = `${"lead in words ".repeat(30)}the medic payload trick ${"tail ".repeat(40)}`;
		const out = excerptAround(text, "Medic Payload", 80);
		expect(out).toContain("medic payload");
		expect(out.startsWith("…")).toBe(true);
		expect(out.endsWith("…")).toBe(true);
		expect(excerptAround("short text", "short", 80)).toBe("short text");
		// Not found: from the start.
		expect(excerptAround(text, "absent", 20).startsWith("lead")).toBe(true);
	});

	test("searchOffset only reads small whole numbers", () => {
		expect(searchOffset(undefined)).toBe(0);
		expect(searchOffset("15")).toBe(15);
		for (const bad of ["-1", "abc", "99999"]) {
			expect(() => searchOffset(bad)).toThrow("Invalid pagination cursor");
		}
	});

	test("rankHits orders by match, newest or replies", () => {
		const hit = (id: string, score: number, at: number, comments: number) => ({
			at,
			score,
			thread: { _id: id, commentCount: comments },
		});
		const hits = [hit("a", 1, 30, 5), hit("b", 5, 10, 1), hit("c", 2, 20, 9)];
		const order = (sort: "relevance" | "newest" | "replies") =>
			rankHits(hits, sort).map((h) => h.thread._id);
		expect(order("relevance")).toEqual(["b", "c", "a"]);
		expect(order("newest")).toEqual(["a", "c", "b"]);
		expect(order("replies")).toEqual(["c", "a", "b"]);
	});
});

beforeAll(async () => {
	await createDb({ DATABASE_URL: SERVER_TEST_DB_URL, NODE_ENV: "test" });
	await resetTestDatabase();
	await Promise.all([
		ForumThreadModel.createIndexes(),
		ForumCommentModel.createIndexes(),
	]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("forum search", () => {
	test("finds replies, keeps archived threads, filters and sorts", async () => {
		const author = await makeUser();
		const replier = await makeUser();
		const mod = await makeUser("admin");
		const guides = await ForumCategoryModel.create({ name: "Guides" });

		const byTitle = await createThread(author, {
			message: "how to rocket jump over the gate",
			tagIds: [String(guides._id)],
			title: "Sticky trimping guide",
		});
		const byReply = await createThread(author, {
			message: "what loadout should I run",
			tagIds: [],
			title: "Loadout question",
		});
		await createComment(author, byReply.id, { content: "any ideas?" });
		const reply = await createComment(replier, byReply.id, {
			content: "Try sticky trimping on the second point, it is quick.",
		});
		const replyId = reply.comment.id;

		// Both: the title match and the reply-only match, the reply linked.
		const found = await listThreads({ feed: "search", q: "sticky trimping" });
		expect(ids(found.items)).toEqual(
			expect.arrayContaining([byTitle.id, byReply.id])
		);
		const titleHit = found.items.find((t) => t.id === byTitle.id);
		const replyHit = found.items.find((t) => t.id === byReply.id);
		expect(titleHit?.match).toBeNull();
		expect(replyHit?.match?.commentId).toBe(replyId);
		expect(replyHit?.match?.author.name).toBe(replier.name);
		expect(replyHit?.match?.excerpt.toLowerCase()).toContain("sticky trimping");
		// Best match first: the title weighs more than a reply.
		expect(found.items[0]?.id).toBe(byTitle.id);

		// Most replies first.
		const busiest = await listThreads({
			feed: "search",
			q: "sticky trimping",
			sort: "replies",
		});
		expect(busiest.items[0]?.id).toBe(byReply.id);

		// Category: only the tagged thread.
		const inGuides = await listThreads({
			category: String(guides._id),
			feed: "search",
			q: "sticky trimping",
		});
		expect(ids(inGuides.items)).toEqual([byTitle.id]);

		// Date range: an old reply falls out of "past week" and into "older".
		await ForumCommentModel.updateOne(
			{ _id: replyId },
			{ createdAt: new Date(Date.now() - 400 * DAY_MS) }
		);
		const recent = await listThreads({
			feed: "search",
			from: new Date(Date.now() - 7 * DAY_MS),
			q: "sticky trimping",
		});
		expect(ids(recent.items)).toEqual([byTitle.id]);
		const older = await listThreads({
			feed: "search",
			q: "sticky trimping",
			to: new Date(Date.now() - 365 * DAY_MS),
		});
		expect(ids(older.items)).toEqual([byReply.id]);

		// Archived threads stay in the results, marked archived.
		await staffUpdateThread(
			{ id: mod.id, name: mod.name, role: "admin", steamId: mod.steamId },
			byTitle.id,
			{ archived: true }
		);
		const withArchived = await listThreads({
			feed: "search",
			q: "sticky trimping",
		});
		expect(withArchived.items.find((t) => t.id === byTitle.id)?.archived).toBe(
			true
		);

		// Deleted replies are not found.
		await ForumCommentModel.updateOne({ _id: replyId }, { deleted: 1 });
		const afterDelete = await listThreads({
			feed: "search",
			q: "sticky trimping",
		});
		expect(ids(afterDelete.items)).not.toContain(byReply.id);
	});

	test("leaves out replies under a hidden comment", async () => {
		const [author, commenter, replier, reader] = [
			await makeUser(),
			await makeUser(),
			await makeUser(),
			await makeUser(),
		];
		const thread = await createThread(author, {
			message: "which map next",
			tagIds: [],
			title: "Map vote",
		});
		const { comment } = await createComment(commenter, thread.id, {
			content: "not this one",
		});
		await createComment(replier, thread.id, {
			content: "hidden bunker strategy",
			replyTo: comment.id,
		});
		const search = async (viewer: Viewer | null) => {
			const found = await listThreads({
				feed: "search",
				q: "hidden bunker",
				viewer,
			});
			return ids(found.items);
		};
		expect(await search(reader)).toEqual([thread.id]);

		// The reader blocked who wrote the comment above it.
		await BlockModel.create({ blockedId: commenter.id, blockerId: reader.id });
		expect(await search(reader)).toEqual([]);
		expect(await search(null)).toEqual([thread.id]);

		// The comment above it is deleted.
		await ForumCommentModel.updateOne({ _id: comment.id }, { deleted: 1 });
		expect(await search(null)).toEqual([]);
	});

	test("pages through results by offset", async () => {
		const author = await makeUser();
		const made: string[] = [];
		for (let i = 0; i < 3; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: threads are made one after another so the pages have a known order
			const t = await createThread(author, {
				message: `body ${i}`,
				tagIds: [],
				title: `Pagination medic ${i}`,
			});
			made.push(t.id);
		}
		const first = await listThreads({
			feed: "search",
			limit: 2,
			q: "pagination medic",
			sort: "newest",
		});
		expect(first.items).toHaveLength(2);
		expect(first.nextCursor).toBe("2");
		const second = await listThreads({
			cursor: first.nextCursor ?? undefined,
			feed: "search",
			limit: 2,
			q: "pagination medic",
			sort: "newest",
		});
		expect(second.nextCursor).toBeNull();
		expect([...ids(first.items), ...ids(second.items)].sort()).toEqual(
			[...made].sort()
		);
	});

	test("replies the search may not show do not crowd out the others (#4475)", async () => {
		const author = await makeUser();
		const blocked = await makeUser();
		const reader = await makeUser();
		await BlockModel.create({ blockedId: blocked.id, blockerId: reader.id });
		const maps = await ForumCategoryModel.create({ name: "Maps" });
		const start = Date.now() - DAY_MS;
		const reply = (threadId: string, at: number) => ({
			authorId: new mongoose.Types.ObjectId(author.id),
			createdAt: new Date(at),
			message: "the quillwort shortcut",
			steamId: author.steamId,
			threadId: new mongoose.Types.ObjectId(threadId),
		});
		const thread = (by: Viewer & { steamId: string }, tagIds: string[] = []) =>
			createThread(by, { message: "talk", tagIds, title: "Talk" });
		const inMaps = await thread(author, [String(maps._id)]);
		await ForumCommentModel.create(reply(inMaps.id, start));
		const crowd = async (threadId: string) => {
			await ForumCommentModel.insertMany(
				Array.from({ length: SEARCH_CANDIDATES + 1 }, (_, i) =>
					reply(threadId, start + 1000 + i)
				)
			);
		};
		const found = async (
			opts: { category?: string; viewer?: Viewer } = {}
		): Promise<string[]> =>
			ids(
				(
					await listThreads({
						feed: "search",
						q: "quillwort",
						sort: "newest",
						...opts,
					})
				).items
			);

		const elsewhere = await thread(author);
		await crowd(elsewhere.id);
		expect(await found({ category: String(maps._id) })).toEqual([inMaps.id]);
		expect(await found()).toContain(elsewhere.id);

		await ForumThreadModel.updateOne(
			{ _id: elsewhere.id },
			{ $set: { deleted: 2 } }
		);
		expect(await found()).toEqual([inMaps.id]);

		const byBlocked = await thread(blocked);
		await crowd(byBlocked.id);
		expect(await found({ viewer: reader })).toEqual([inMaps.id]);
	});

	test("finds a three-letter word", async () => {
		const author = await makeUser();
		const thread = await createThread(author, {
			message: "anyone up for a tour of duty tonight",
			tagIds: [],
			title: "Looking for an mvm group",
		});
		const found = await listThreads({ feed: "search", q: "mvm" });
		expect(ids(found.items)).toEqual([thread.id]);
	});

	test("a cursor it can't read is refused, not the first page again (#4179)", async () => {
		await expect(
			listThreads({ cursor: "abc", feed: "search", q: "medic" })
		).rejects.toMatchObject({ code: "INVALID_CURSOR", status: 400 });
	});

	test("short terms are refused", async () => {
		await expect(
			listThreads({ feed: "search", q: "ab" })
		).rejects.toMatchObject({ code: "SEARCH_TOO_SHORT" });
	});
});

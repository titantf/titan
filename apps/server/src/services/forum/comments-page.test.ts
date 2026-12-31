// Thread comments are cursor-paginated by top-level comment: every comment is
// reachable (the old list stopped at 2,000), replies ride with their parent,
// and one page reads only that page's documents.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	ForumCommentModel,
	ForumThreadModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import { testDatabaseUrl } from "../../testing/db";
import { namespaceOf, profileOps } from "../../testing/profiler";
import { clearPostCountCache, loadPostCounts } from "./authors";
import { COMMENTS_DEFAULT_LIMIT, listComments } from "./comments";

const DB_URL =
	process.env.FORUM_PAGE_TEST_DATABASE_URL ?? testDatabaseUrl("forum_comments");

const TOP = 230;
/** Every tenth top-level comment has two; the deleted one has none. */
const NESTED = 2 * (TOP / 10);
const TOP_RE = /top (\d+)/;
const authorId = new mongoose.Types.ObjectId();
let threadId = "";

beforeAll(async () => {
	await mongoose.connect(DB_URL, { autoIndex: true });
	await Promise.all(
		[ForumCommentModel, ForumThreadModel, ProfileModel].map((m) =>
			m.createCollection().then(() => m.syncIndexes())
		)
	);
	await ProfileModel.create({
		name: "Commenter",
		steamId: "76561198000000042",
		userId: authorId,
	});
	const [thread] = await ForumThreadModel.create([
		{ authorId, message: "body", steamId: "76561198000000042", title: "Long" },
	]);
	threadId = String(thread?._id);
	const start = Date.UTC(2026, 0, 1);
	const top = Array.from({ length: TOP }, (_, i) => ({
		_id: new mongoose.Types.ObjectId(),
		authorId,
		// Pairs share a timestamp: the cursor must break ties on _id.
		createdAt: new Date(start + Math.floor(i / 2) * 1000),
		deleted: i === 5 ? 1 : 0,
		message: `top ${i}`,
		steamId: "76561198000000042",
		threadId: thread?._id,
	}));
	const replies = top.flatMap((parent, i) =>
		i % 10 === 0
			? [1, 2].map((r) => ({
					authorId,
					createdAt: new Date(parent.createdAt.getTime() + r),
					message: `reply ${i}.${r}`,
					parentId: parent._id,
					steamId: "76561198000000042",
					threadId: thread?._id,
				}))
			: []
	);
	await ForumCommentModel.insertMany([...top, ...replies]);
}, 60_000);

afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("listComments", () => {
	test("walks every top-level comment in order, replies attached", async () => {
		const seen: string[] = [];
		let cursor: string | undefined;
		let pages = 0;
		do {
			// biome-ignore lint/performance/noAwaitInLoops: cursor pages are sequential
			const page = await listComments(threadId, null, { cursor, limit: 40 });
			expect(page.total).toBe(TOP - 1 + NESTED);
			for (const c of page.items) {
				seen.push(c.html);
				const n = Number(TOP_RE.exec(c.html)?.[1]);
				expect(c.replies.map((r) => r.html)).toEqual(
					n % 10 === 0
						? [
								expect.stringContaining(`reply ${n}.1`),
								expect.stringContaining(`reply ${n}.2`),
							]
						: []
				);
			}
			cursor = page.nextCursor ?? undefined;
			pages += 1;
		} while (cursor && pages < 20);
		expect(pages).toBe(Math.ceil((TOP - 1) / 40));
		const expected = Array.from({ length: TOP }, (_, i) => i).filter(
			(i) => i !== 5
		);
		expect(seen.map((h) => Number(TOP_RE.exec(h)?.[1]))).toEqual(expected);
	});

	test("old clients (no limit) get a bounded first page", async () => {
		const page = await listComments(threadId, null);
		expect(page.items).toHaveLength(COMMENTS_DEFAULT_LIMIT);
		expect(page.nextCursor).toBeTruthy();
	});

	test("one conversation says how many top-level comments the thread has", async () => {
		const [first] = (await listComments(threadId, null, { limit: 1 })).items;
		const page = await listComments(threadId, null, { focus: first?.id });
		expect(page.items.map((c) => c.id)).toEqual([String(first?.id)]);
		// The list is paged by these; `total` has the replies under them too.
		expect(page.topLevel).toBe(TOP - 1);
		expect(page.total).toBe(TOP - 1 + NESTED);
	});

	test("a page reads only its own comments", async () => {
		const { ops } = await profileOps(
			async () => {
				const first = await listComments(threadId, null, { limit: 20 });
				await listComments(threadId, null, {
					cursor: first.nextCursor ?? undefined,
					limit: 20,
				});
			},
			{ ns: namespaceOf("forum_comments") }
		);
		expect(ops.length).toBeGreaterThan(0);
		for (const op of ops) {
			expect(op.planSummary).not.toContain("COLLSCAN");
			// limit + 1 rows, plus the cursor row itself on later pages.
			expect(op.docsExamined ?? 0).toBeLessThanOrEqual(22);
			// Only the replies of the page's parents are sorted in memory.
			if (op.hasSortStage) {
				expect(op.command?.filter?.parentId?.$in).toBeDefined();
			}
		}
	});
});

describe("loadPostCounts", () => {
	test("is cached per author", async () => {
		clearPostCountCache();
		const before = await loadPostCounts([authorId]);
		expect(before.get(String(authorId))).toBe(1 + TOP - 1 + NESTED);
		await ForumCommentModel.create({
			authorId,
			message: "late",
			steamId: "76561198000000042",
			threadId,
		});
		// Served from the cache until the TTL; a cleared cache sees the new post.
		expect((await loadPostCounts([authorId])).get(String(authorId))).toBe(
			before.get(String(authorId))
		);
		clearPostCountCache();
		expect((await loadPostCounts([authorId])).get(String(authorId))).toBe(
			(before.get(String(authorId)) ?? 0) + 1
		);
	});
});

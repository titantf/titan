// Threads by players the viewer blocked (#1313) against the local replica set
// (throwaway db): gone from every thread list for the blocker only, with full
// pages, and back after the unblock.
// Run: cd apps/server && bun test src/services/forum/blocked-threads.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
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
import { setBlock } from "../social/blocks";
import { listUserThreads } from "../social/profile-extras";
import { createComment } from "./comments";
import { getThreadDetail } from "./detail";
import {
	latestThreadId,
	listThreads,
	newThreadsAfter,
	pinnedThreads,
} from "./feeds";
import { relatedThreads } from "./related";
import type { Viewer } from "./shared";
import { listStaffThreads } from "./staff-lists";
import { createThread } from "./threads";

type Player = Viewer & { name: string; role: string; steamId: string };

let seq = 0;
async function makeUser(role = "user"): Promise<Player> {
	seq += 1;
	const steamId = String(76_561_198_300_000_000n + BigInt(seq));
	const name = `blocker${seq}`;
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

const oid = (id: string) => new mongoose.Types.ObjectId(id);
const ids = (items: { id: string }[]) => items.map((t) => t.id);
const block = (viewer: Player, target: Player, blocked = true) =>
	setBlock(oid(viewer.id), target.steamId, blocked);

let reader: Player;
let blockedPlayer: Player;
let friend: Player;
let category = "";
/** Threads by turns, oldest first: friend, blocked, friend, blocked, ... */
const byFriend: string[] = [];
const byBlocked: string[] = [];

beforeAll(async () => {
	await createDb({ DATABASE_URL: SERVER_TEST_DB_URL, NODE_ENV: "test" });
	await resetTestDatabase();
	await Promise.all([
		ForumThreadModel.createIndexes(),
		ForumCommentModel.createIndexes(),
	]);
	reader = await makeUser();
	blockedPlayer = await makeUser();
	friend = await makeUser();
	const guides = await ForumCategoryModel.create({ name: "Guides" });
	category = String(guides._id);
	const turns = [1, 2, 3].flatMap((n) => [
		{ author: friend, made: byFriend, n },
		{ author: blockedPlayer, made: byBlocked, n },
	]);
	for (const { author, made, n } of turns) {
		// biome-ignore lint/performance/noAwaitInLoops: the order is under test
		const { id } = await createThread(author, {
			message: `sticky trimping lesson ${n}`,
			tagIds: [category],
			title: `Sticky trimping ${n}`,
		});
		made.push(id);
	}
	await block(reader, blockedPlayer);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("threads by blocked players", () => {
	test("leave the main and category lists, for the blocker only", async () => {
		const check = async (feed: "new" | "recent") => {
			const mine = await listThreads({ category, feed, viewer: reader });
			expect(ids(mine.items).sort()).toEqual([...byFriend].sort());
			const signedOut = await listThreads({ category, feed });
			expect(signedOut.items).toHaveLength(6);
			const theirs = await listThreads({ feed, viewer: blockedPlayer });
			expect(theirs.items).toHaveLength(6);
		};
		await check("new");
		await check("recent");
	});

	test("pages stay full and the cursor walks every other thread once", async () => {
		const first = await listThreads({ feed: "new", limit: 2, viewer: reader });
		expect(ids(first.items)).toEqual([byFriend[2] ?? "", byFriend[1] ?? ""]);
		expect(first.nextCursor).not.toBeNull();
		const second = await listThreads({
			cursor: first.nextCursor ?? undefined,
			feed: "new",
			limit: 2,
			viewer: reader,
		});
		expect(ids(second.items)).toEqual([byFriend[0] ?? ""]);
		expect(second.nextCursor).toBeNull();
	});

	test("are not announced as new", async () => {
		const after = byFriend.at(-1);
		const mine = await newThreadsAfter({ after, feed: "new", viewer: reader });
		expect(mine.items).toEqual([]);
		const signedOut = await newThreadsAfter({ after, feed: "new" });
		expect(ids(signedOut.items)).toEqual([byBlocked[2] ?? ""]);
		expect(await latestThreadId(reader)).toBe(byFriend[2] ?? "");
		expect(await latestThreadId()).toBe(byBlocked[2] ?? "");
	});

	test("leave related threads, and pinned ones", async () => {
		const related = await relatedThreads(byFriend[0] ?? "", reader);
		expect(ids(related.items).sort()).toEqual(byFriend.slice(1).sort());
		const pin = (pinned: boolean) =>
			ForumThreadModel.updateOne(
				{ _id: oid(byBlocked[0] ?? "") },
				{ $set: { pinned } }
			);
		await pin(true);
		expect(await pinnedThreads(reader)).toEqual([]);
		expect(ids(await pinnedThreads())).toEqual([byBlocked[0] ?? ""]);
		await pin(false);
	});

	test("leave search, also when only their reply matches", async () => {
		await createComment(blockedPlayer, byFriend[0] ?? "", {
			content: "bring the quickiebomb launcher",
		});
		const search = (q: string, viewer: Player | null) =>
			listThreads({ feed: "search", q, viewer });
		const mine = await search("sticky trimping", reader);
		expect(ids(mine.items).sort()).toEqual([...byFriend].sort());
		expect((await search("sticky trimping", null)).items).toHaveLength(6);
		expect((await search("quickiebomb", reader)).items).toEqual([]);
		expect(ids((await search("quickiebomb", null)).items)).toEqual([
			byFriend[0] ?? "",
		]);
	});

	test("their replies leave the thread's list of who commented", async () => {
		const id = byFriend[1] ?? "";
		await createComment(friend, id, { content: "ask me anything" });
		await createComment(blockedPlayer, id, { content: "first" });
		const names = async (viewer: Player | null) => {
			const { stats } = await getThreadDetail(id, viewer);
			return {
				names: stats.commenters.map((c) => c.author.name).sort(),
				users: stats.users,
			};
		};
		expect(await names(null)).toEqual({
			names: [blockedPlayer.name, friend.name].sort(),
			users: 2,
		});
		expect(await names(reader)).toEqual({ names: [friend.name], users: 1 });
	});

	test("leave their profile's Forum tab", async () => {
		const page = { limit: 10, page: 1 };
		const author = oid(blockedPlayer.id);
		const mine = await listUserThreads(author, page, reader);
		expect(mine).toMatchObject({ items: [], pages: 1, total: 0 });
		expect((await listUserThreads(author, page)).total).toBe(3);
	});

	test("a pinned thread stays on its author's Forum tab (#4356)", async () => {
		const author = oid(blockedPlayer.id);
		const pin = (pinned: boolean) =>
			ForumThreadModel.updateOne(
				{ _id: oid(byBlocked[0] ?? "") },
				{ $set: { pinned } }
			);
		await pin(true);
		const { items, total } = await listUserThreads(author, {
			limit: 10,
			page: 1,
		});
		expect(total).toBe(3);
		expect(ids(items)).toContain(byBlocked[0] ?? "");
		await pin(false);
	});

	test("stay in the staff list of a moderator who blocked them", async () => {
		const mod = await makeUser("admin");
		await block(mod, blockedPlayer);
		const staff = await listStaffThreads(
			{ limit: 50, page: 1, sort: "newest", state: "all" },
			{ ...mod, role: "admin" }
		);
		expect(staff.items).toHaveLength(6);
	});

	test("are back after the unblock", async () => {
		await block(reader, blockedPlayer, false);
		const mine = await listThreads({ feed: "new", viewer: reader });
		expect(mine.items).toHaveLength(6);
		await block(reader, blockedPlayer);
	});
});

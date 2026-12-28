// The threads and replies of a forum category (#435) against the local replica
// set (throwaway db): removed threads and other categories do not count.
// Run: cd apps/server && bun test src/services/forum/category-stats.test.ts
import { afterAll, beforeAll, expect, test } from "bun:test";
import {
	createDb,
	ForumCategoryModel,
	ForumThreadModel,
	mongoose,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { categoryStats, listStaffCategories } from "./categories";

beforeAll(async () => {
	await createDb({ DATABASE_URL: SERVER_TEST_DB_URL, NODE_ENV: "test" });
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("counts the threads that are there, and their replies", async () => {
	const guides = await ForumCategoryModel.create({ name: "Guides" });
	const empty = await ForumCategoryModel.create({ name: "Empty" });
	const thread = (commentCount: number, deleted: number) => ({
		authorId: new mongoose.Types.ObjectId(),
		commentCount,
		deleted,
		steamId: "76561198300000001",
		tagIds: [guides._id],
		title: `Thread ${commentCount}`,
	});
	await ForumThreadModel.create([
		thread(2, 0),
		thread(5, 0),
		thread(40, 1),
		thread(80, 2),
	]);

	expect(await categoryStats(String(guides._id))).toMatchObject({
		name: "Guides",
		replies: 7,
		threads: 2,
	});
	expect(await categoryStats(String(empty._id))).toMatchObject({
		replies: 0,
		threads: 0,
	});
	// The staff console counts the same threads (#4480).
	const staffRows = await listStaffCategories();
	expect(
		Object.fromEntries(staffRows.map((row) => [row.name, row.threadCount]))
	).toEqual({ Empty: 0, Guides: 2 });
});

// The move of the old patch notes and the in-game news into the one list of
// updates (#1962): everything arrives with its text, dates, likes and views,
// nothing else is written, and a second run changes nothing.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/updates/move.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const {
	BlogPostModel,
	mongoose,
	PatchModel,
	PostModel,
	ServerNewsModel,
	UpdateEntryModel,
} = await import("@hype/db");
const { moveToUpdates } = await import("./move");
const { syncHypeRecords } = await import("./hype-sync");
const { clearCache } = await import("../stats/cache");
const { listUpdates } = await import("./queries");
const { newUpdates } = await import("../whats-new/more-lists");

const HOUR = 3_600_000;
const NOW = new Date();
const at = (hours: number) => new Date(NOW.getTime() + hours * HOUR);
const MODELS = [
	BlogPostModel,
	PatchModel,
	PostModel,
	ServerNewsModel,
	UpdateEntryModel,
];

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase(mongoose.connection, MODELS);
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	clearCache("whats-new:");
	await Promise.all(MODELS.map((m) => m.collection.deleteMany({})));
});

const rowOf = (id: unknown) =>
	UpdateEntryModel.findOne({ "source.id": String(id) }).lean();

/** Every document of every collection but `updates`. */
async function everythingElse() {
	const { db } = mongoose.connection;
	const names = (await db?.listCollections().toArray())
		?.map((c) => c.name)
		.filter((name) => name !== "updates" && !name.startsWith("system."))
		.sort();
	const all: Record<string, unknown[]> = {};
	for (const name of names ?? []) {
		// biome-ignore lint/performance/noAwaitInLoops: a handful of small test collections
		const docs = await db?.collection(name).find({}).sort({ _id: 1 }).toArray();
		if (docs && docs.length > 0) {
			all[name] = docs;
		}
	}
	return JSON.stringify(all);
}

async function patches() {
	const old = await PatchModel.create({
		content: "## Changes\n\n- Faster loadouts",
		createdAt: at(-900),
		legacyId: 42,
		number: "4.2",
		publishedAt: at(-800),
		title: "Harvest Moon",
		updatedAt: at(-700),
		viewCount: 31,
		visible: true,
	});
	const draft = await PatchModel.create({
		content: "Not ready",
		createdAt: at(-20),
		number: "4.3",
		updatedAt: at(-20),
		visible: false,
	});
	const post = {
		kind: "patch" as const,
		payload: { legacyPatchId: 42 },
	};
	await PostModel.create({ ...post, likeCount: 0 });
	const liked = await PostModel.create({
		...post,
		commentCount: 2,
		likeCount: 5,
	});
	return { draft, liked, old };
}

const newsItem = (fields: Record<string, unknown>) =>
	ServerNewsModel.create({
		endsAt: at(48),
		startsAt: at(-2),
		title: "Double XP",
		...fields,
	});

describe("patch notes", () => {
	test("arrive with their text, date, views, likes and address; the draft stays hidden", async () => {
		const { draft, liked, old } = await patches();
		const result = await moveToUpdates({ now: NOW, write: true });
		expect(result.missing).toEqual([]);
		expect(result.patches).toMatchObject({ created: 2, total: 2 });
		expect(result.posts).toEqual({
			comments: 2,
			likes: 5,
			linked: 1,
			unlinked: 1,
		});
		const row = await rowOf(old._id);
		expect(row).toMatchObject({
			body: { text: "## Changes\n\n- Faster loadouts" },
			date: old.publishedAt,
			hidden: false,
			patchNumber: "4.2",
			ref: { kind: "patch", path: "/patches/4.2" },
			title: "Patch 4.2: Harvest Moon",
			type: "patch",
			viewCount: 31,
		});
		expect(String(row?.feedPostId)).toBe(String(liked._id));
		expect(await rowOf(draft._id)).toMatchObject({
			hidden: true,
			patchNumber: "4.3",
			title: "Patch 4.3",
		});
		const page = await listUpdates({ page: 1, sort: "newest" });
		expect(JSON.stringify(page)).toContain("Harvest Moon");
		expect(JSON.stringify(page)).not.toContain("Patch 4.3");
	});

	test("a row that was there keeps its id and address; the sweep leaves it alone", async () => {
		const { old } = await patches();
		const known = await UpdateEntryModel.create({
			date: old.publishedAt,
			slug: "the-old-address",
			source: {
				id: String(old._id),
				kind: "hype-patches",
				url: "/patches/4.2",
			},
			summary: "Faster loadouts.",
			title: "Patch 4.2: Harvest Moon",
			type: "patch",
		});
		const result = await moveToUpdates({ now: NOW, write: true });
		expect(result.patches).toMatchObject({ created: 1, refreshed: 1 });
		expect((await syncHypeRecords(NOW)).removed).toBe(0);
		const row = await rowOf(old._id);
		expect(String(row?._id)).toBe(String(known._id));
		expect(row?.slug).toBe("the-old-address");
		expect(row?.body?.text).toContain("Faster loadouts");
	});
});

describe("in-game news", () => {
	test("keeps its id, text, link and dates; one still to start is not public or told yet", async () => {
		const live = await newsItem({
			body: "Play *now*\nsee https://titan.tf/a_b_c",
			link: "https://titan.tf/events",
		});
		const ended = await newsItem({
			endsAt: at(-500),
			legacyId: 7,
			startsAt: at(-600),
			title: "Old times",
		});
		const next = await newsItem({ startsAt: at(24), title: "Later on" });
		const result = await moveToUpdates({ now: NOW, write: true });
		expect(result.missing).toEqual([]);
		expect(result.gameNews).toMatchObject({ created: 3, total: 3 });

		const row = await rowOf(live._id);
		expect(String(row?._id)).toBe(String(live._id));
		expect(row).toMatchObject({
			date: live.startsAt,
			game: { endsAt: live.endsAt, startsAt: live.startsAt, toldAt: NOW },
			link: "https://titan.tf/events",
			summary: "Play *now* see https://titan.tf/a_b_c",
			title: "Double XP",
			type: "update",
		});
		expect(row?.body?.text).toBe("Play \\*now\\*\nsee https://titan.tf/a_b_c");
		expect((await rowOf(ended._id))?.game?.endsAt).toEqual(ended.endsAt);
		expect((await rowOf(next._id))?.game?.toldAt ?? null).toBeNull();
		const page = await listUpdates({ page: 1, sort: "newest" });
		expect(page.items.map((item) => item.title)).toEqual([
			"Double XP",
			"Old times",
		]);
	});
});

describe("what is new on the Updates page", () => {
	test("a patch counts, a blog post has a page of its own (#6474)", async () => {
		const entry = (title: string, type: string, kind: string) => ({
			body: { format: "site", text: "Text" },
			createdAt: at(-2),
			date: at(-2),
			slug: title,
			source: { id: title, kind, url: "https://titan.tf/x" },
			title,
			type,
			updatedAt: at(-2),
		});
		const { insertedIds } = await UpdateEntryModel.collection.insertMany([
			entry("Patch", "patch", "hype-patches"),
			entry("Post", "blog", "hype-blog"),
		]);
		const { items } = await newUpdates();
		expect(items.map(({ id }) => id)).toEqual([String(insertedIds[0])]);
	});
});

describe("the move", () => {
	test("a dry run writes nothing; a real one writes only updates and marks nothing as new", async () => {
		await patches();
		await newsItem({});
		const before = await everythingElse();
		const dry = await moveToUpdates({ now: NOW });
		expect(dry.missing).toHaveLength(3);
		expect(dry.patches.created + dry.gameNews.created).toBe(3);
		expect(await UpdateEntryModel.countDocuments({})).toBe(0);

		await moveToUpdates({ now: NOW, write: true });
		expect(await UpdateEntryModel.countDocuments({})).toBe(3);
		expect(await everythingElse()).toBe(before);
		expect((await newUpdates()).items).toEqual([]);
	});

	test("a second run changes nothing; an edited record is refreshed, a deleted one hidden", async () => {
		const { old } = await patches();
		const kept = await newsItem({});
		const gone = await newsItem({ title: "Wrong one" });
		const first = new Date(Date.now() + 1000);
		await moveToUpdates({ now: first, write: true });
		const before = JSON.stringify(await UpdateEntryModel.find({}).lean());
		const again = await moveToUpdates({ write: true });
		expect(again.patches).toMatchObject({ refreshed: 0, unchanged: 2 });
		expect(again.gameNews).toMatchObject({ refreshed: 0, unchanged: 2 });
		expect(JSON.stringify(await UpdateEntryModel.find({}).lean())).toBe(before);

		await ServerNewsModel.collection.updateOne(
			{ _id: kept._id },
			{ $set: { title: "Triple XP", updatedAt: at(1) } }
		);
		await PatchModel.collection.updateOne(
			{ _id: old._id },
			{ $set: { viewCount: 40 } }
		);
		await ServerNewsModel.collection.deleteOne({ _id: gone._id });
		const third = await moveToUpdates({ write: true });
		expect(third.gameNews).toMatchObject({ hidden: 1, refreshed: 1 });
		expect((await rowOf(kept._id))?.title).toBe("Triple XP");
		expect((await rowOf(gone._id))?.hidden).toBe(true);
		expect((await rowOf(old._id))?.viewCount).toBe(40);
	});

	test("a row staff changed in the new form is never written over", async () => {
		const item = await newsItem({});
		await moveToUpdates({ now: NOW, write: true });
		await UpdateEntryModel.updateOne(
			{ _id: item._id },
			{ $set: { staffEditedAt: NOW, title: "Staff title" } }
		);
		await ServerNewsModel.collection.updateOne(
			{ _id: item._id },
			{ $set: { title: "Old title", updatedAt: at(1) } }
		);
		const again = await moveToUpdates({ write: true });
		expect(again.gameNews).toMatchObject({ refreshed: 0, unchanged: 1 });
		expect((await rowOf(item._id))?.title).toBe("Staff title");
	});
});

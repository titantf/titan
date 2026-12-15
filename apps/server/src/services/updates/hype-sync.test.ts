// Rows for hype's own records: which records get one, what the row says,
// re-runs that change nothing, and rows removed when their record is hidden.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/updates/hype-sync.test.ts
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
	AdventCalendarModel,
	BlogPostModel,
	CalendarPostModel,
	EventModel,
	mongoose,
	PatchModel,
	SecretSantaEventModel,
	UpdateEntryModel,
	UserModel,
} = await import("@hype/db");
const { LEGENDS_PAGE, syncHypeRecords } = await import("./hype-sync");

const NOW = new Date("2026-12-08T02:00:00Z");
const day = (iso: string) => new Date(`${iso}T12:00:00Z`);

const MODELS = [
	AdventCalendarModel,
	BlogPostModel,
	CalendarPostModel,
	EventModel,
	PatchModel,
	SecretSantaEventModel,
	UpdateEntryModel,
	UserModel,
];

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	// Only the indexes of the collections this file writes (the slug and
	// source keys the sync relies on), not the whole app's.
	await resetTestDatabase(mongoose.connection, MODELS);
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await Promise.all(MODELS.map((m) => m.collection.deleteMany({})));
});

async function user(role: string) {
	const _id = new mongoose.Types.ObjectId();
	await UserModel.collection.insertOne({
		_id,
		email: `${_id}@example.test`,
		name: role,
		role,
	});
	return _id;
}

const rows = () => UpdateEntryModel.find({}).sort({ date: 1 }).lean();

describe("syncHypeRecords", () => {
	test("published blog posts and patch notes, not the hidden ones", async () => {
		const blog = await BlogPostModel.create({
			banner: "https://cdn.titan.tf/blog/winter.png",
			content: "# Winter\n\nSnow is falling on every map this month.",
			publishedAt: day("2026-11-30"),
			title: "Winter on titan.tf",
			visible: true,
		});
		await BlogPostModel.create({ title: "Draft", visible: false });
		const patch = await PatchModel.create({
			content: "## Changes\n\n- Faster loadouts",
			number: "4.2",
			publishedAt: day("2026-12-01"),
			title: "Harvest Moon",
			visible: true,
		});
		await PatchModel.create({
			number: "4.3",
			title: "Patch 4.3",
			visible: true,
			publishedAt: day("2026-12-02"),
		});

		const result = await syncHypeRecords(NOW);
		expect(result).toEqual({
			created: 3,
			removed: 0,
			unchanged: 0,
			updated: 0,
		});
		const [blogRow, patchRow, plainPatch] = await rows();
		expect(blogRow).toMatchObject({
			body: null,
			cover: {
				alt: "Winter on titan.tf",
				url: "https://cdn.titan.tf/blog/winter.png",
			},
			major: false,
			ref: { id: String(blog._id), kind: "blog", path: `/blog/${blog._id}` },
			slug: "winter-on-titan-tf-2026-11-30",
			source: {
				id: String(blog._id),
				kind: "hype-blog",
				url: `/blog/${blog._id}`,
			},
			summary: "Snow is falling on every map this month.",
			type: "blog",
		});
		expect(patchRow).toMatchObject({
			ref: { id: String(patch._id), kind: "patch", path: "/patches/4.2" },
			summary: "Faster loadouts.",
			title: "Patch 4.2: Harvest Moon",
			type: "patch",
		});
		expect(plainPatch?.title).toBe("Patch 4.3");
	});

	test("events: staff or system hosted and started; not players', future or pending ones", async () => {
		const staff = await user("admin");
		const player = await user("user");
		await EventModel.create([
			{
				hostId: staff,
				startAt: day("2026-10-31"),
				title: "Scream Fortress night",
			},
			{ startAt: day("2026-11-15"), title: "Server of the week" },
			{
				hostId: player,
				startAt: day("2026-11-20"),
				title: "My jump map party",
			},
			{ startAt: day("2026-12-24"), title: "Smissmas eve" },
			{
				pending: true,
				startAt: day("2026-11-01"),
				title: "Waiting for approval",
			},
			{ deleted: true, startAt: day("2026-11-02"), title: "Called off" },
		]);
		await CalendarPostModel.create({
			content: "The schedule of the month.",
			publishedAt: day("2026-12-01"),
			title: "December at the Townhall",
		});
		await syncHypeRecords(NOW);
		const found = await rows();
		expect(found.map((r) => [r.title, r.type, r.major, r.source.kind])).toEqual(
			[
				["Scream Fortress night", "event", true, "hype-events"],
				["Server of the week", "event", false, "hype-events"],
				["December at the Townhall", "event", false, "hype-events"],
			]
		);
		expect(found[2]?.ref?.kind).toBe("calendar");
		expect(found[2]?.source.id.startsWith("calendar-")).toBe(true);
	});

	test("Advent calendars once live, Secret Santa rounds once sign-ups open, Return of the Legends once a post names it", async () => {
		await AdventCalendarModel.collection.insertMany([
			{
				doors: Array.from({ length: 25 }, (_, k) => ({ day: k + 1 })),
				liveAt: day("2026-12-01"),
				year: 2026,
			},
			{ doors: [], liveAt: day("2027-12-01"), year: 2027 },
		]);
		await SecretSantaEventModel.collection.insertMany([
			{
				deliverAt: day("2025-12-25"),
				signupOpensAt: day("2025-11-20"),
				status: "done",
				year: 2025,
			},
			{
				deliverAt: day("2024-12-25"),
				signupOpensAt: day("2024-11-20"),
				status: "cancelled",
				year: 2024,
			},
		]);
		expect((await syncHypeRecords(NOW)).created).toBe(2);
		await BlogPostModel.create({
			content:
				"Read all about [Return of the Legends](/return-of-the-legends).",
			publishedAt: day("2026-11-10"),
			title: "The big one",
			visible: true,
		});
		await syncHypeRecords(NOW);
		const pages = await UpdateEntryModel.find({ "source.kind": "hype-pages" })
			.sort({ date: 1 })
			.lean();
		expect(pages.map((r) => [r.title, r.date.toISOString(), r.major])).toEqual([
			["Secret Santa 2025", day("2025-11-20").toISOString(), true],
			[LEGENDS_PAGE.title, day("2026-11-10").toISOString(), true],
			["Advent calendar 2026", day("2026-12-01").toISOString(), true],
		]);
		expect(pages[2]?.summary).toBe(
			"25 doors, one a day from 1 December: open each for a reward."
		);
	});

	test("a re-run changes nothing; an edit updates the row; a hidden record loses it", async () => {
		const blog = await BlogPostModel.create({
			content: "First words.",
			publishedAt: day("2026-11-01"),
			title: "Hello",
			visible: true,
		});
		await syncHypeRecords(NOW);
		const slug = (await UpdateEntryModel.findOne({}).lean())?.slug;
		expect(await syncHypeRecords(NOW)).toEqual({
			created: 0,
			removed: 0,
			unchanged: 1,
			updated: 0,
		});

		await BlogPostModel.updateOne(
			{ _id: blog._id },
			{ content: "Second words." }
		);
		expect(await syncHypeRecords(NOW)).toMatchObject({ updated: 1 });
		const row = await UpdateEntryModel.findOne({}).lean();
		expect(row?.summary).toBe("Second words.");
		expect(row?.slug).toBe(slug);

		await BlogPostModel.updateOne({ _id: blog._id }, { visible: false });
		expect(await syncHypeRecords(NOW)).toMatchObject({ removed: 1 });
		expect(await UpdateEntryModel.countDocuments({})).toBe(0);
	});

	test("Steam rows are never removed by the sweep", async () => {
		await UpdateEntryModel.create({
			date: day("2017-01-01"),
			slug: "a-steam-post-2017-01-01",
			source: {
				id: "1",
				kind: "steam",
				url: "https://steamcommunity.com/groups/titantf/announcements/detail/1",
			},
			summary: "A post",
			title: "A steam post",
			type: "announcement",
		});
		expect((await syncHypeRecords(NOW)).removed).toBe(0);
		expect(
			await UpdateEntryModel.countDocuments({ "source.kind": "steam" })
		).toBe(1);
	});
});

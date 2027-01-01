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
import { existsSync } from "node:fs";
import { join } from "node:path";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const {
	AdventCalendarModel,
	BlogPostModel,
	CalendarPostModel,
	ChallengeSetModel,
	EventModel,
	mongoose,
	PatchModel,
	SecretSantaEventModel,
	UpdateEntryModel,
	UserModel,
} = await import("@hype/db");
const { LEGENDS_PAGE, syncHypeRecords } = await import("./hype-sync");

const WEB_PUBLIC = join(import.meta.dir, "../../../../web/public");
const NOW = new Date("2026-12-08T02:00:00Z");
const day = (iso: string) => new Date(`${iso}T12:00:00Z`);

const MODELS = [
	AdventCalendarModel,
	BlogPostModel,
	CalendarPostModel,
	ChallengeSetModel,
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

/** The doors of 1 to 25 December, as the calendar stores them. */
const adventDoors = (year: number) =>
	Array.from({ length: 25 }, (_, k) => ({
		date: `${year}-12-${String(k + 1).padStart(2, "0")}`,
		day: k + 1,
	}));

const rows = () => UpdateEntryModel.find({}).sort({ date: 1 }).lean();

describe("syncHypeRecords", () => {
	test("published blog posts, not the hidden ones; patch notes are moved, not synced", async () => {
		const blog = await BlogPostModel.create({
			banner: "https://cdn.titan.tf/blog/winter.png",
			content: "# Winter\n\nSnow is falling on every map this month.",
			publishedAt: day("2026-11-30"),
			title: "Winter on titan.tf",
			visible: true,
		});
		await BlogPostModel.create({ title: "Draft", visible: false });
		await PatchModel.create({
			content: "## Changes\n\n- Faster loadouts",
			number: "4.2",
			publishedAt: day("2026-12-01"),
			title: "Harvest Moon",
			visible: true,
		});

		const result = await syncHypeRecords(NOW);
		expect(result).toEqual({
			created: 1,
			removed: 0,
			unchanged: 0,
			updated: 0,
		});
		const [blogRow] = await rows();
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

	test("a past event stays when its host leaves the staff, and goes when it is deleted", async () => {
		const host = await user("mod");
		const event = await EventModel.create({
			hostId: host,
			startAt: day("2026-10-31"),
			title: "Scream Fortress night",
		});
		expect(await syncHypeRecords(NOW)).toMatchObject({ created: 1 });
		await UserModel.collection.updateOne(
			{ _id: host },
			{ $set: { role: "user" } }
		);
		expect(await syncHypeRecords(NOW)).toMatchObject({
			removed: 0,
			unchanged: 1,
		});
		await EventModel.updateOne({ _id: event._id }, { deleted: true });
		expect(await syncHypeRecords(NOW)).toMatchObject({ removed: 1 });
	});

	test("an event joins once it is over, not while it runs (#4509)", async () => {
		const today = new Date("2026-12-08T00:00:00Z");
		await EventModel.create([
			{
				endAt: new Date("2026-12-08T01:59:00Z"),
				startAt: today,
				title: "Early raid",
			},
			{
				endAt: new Date("2026-12-31T00:00:00Z"),
				startAt: day("2026-12-01"),
				title: "Month of raids",
			},
			// Same start and end: the whole day.
			{ endAt: today, startAt: today, title: "Raid day" },
		]);
		const titles = async () => (await rows()).map((r) => r.title);
		await syncHypeRecords(NOW);
		expect(await titles()).toEqual(["Early raid"]);
		await syncHypeRecords(new Date("2026-12-09T00:00:00Z"));
		expect((await titles()).sort()).toEqual(["Early raid", "Raid day"]);
	});

	test("an event without a banner shows its campaign's picture; a banner stays", async () => {
		const [plain, staffed, alone] = await EventModel.create([
			{ startAt: day("2026-11-01"), title: "Paint" },
			{
				banner: "https://cdn.titan.tf/own.png",
				startAt: day("2026-11-02"),
				title: "Own banner",
			},
			{ startAt: day("2026-11-03"), title: "No campaign" },
		]);
		const image = "/art/challenges/events/paint-the-chat.webp";
		const pack = (
			eventId: InstanceType<typeof mongoose.Types.ObjectId> | undefined,
			name: string,
			picture: string
		) =>
			ChallengeSetModel.create({
				categoryId: new mongoose.Types.ObjectId(),
				eventId,
				image: picture,
				name,
			});
		await Promise.all([
			pack(plain?._id, "Paint", image),
			pack(staffed?._id, "Own banner", image),
			pack(alone?._id, "No picture", ""),
		]);
		await syncHypeRecords(NOW);
		expect((await rows()).map((r) => r.cover?.url ?? null)).toEqual([
			image,
			"https://cdn.titan.tf/own.png",
			null,
		]);
	});

	test("Advent calendars once live, Secret Santa rounds once joining opens, Return of the Legends once a post names it", async () => {
		await AdventCalendarModel.collection.insertMany([
			{
				doors: adventDoors(2026),
				liveAt: day("2026-12-01"),
				year: 2026,
			},
			{ doors: [], liveAt: day("2027-12-01"), year: 2027 },
		]);
		await SecretSantaEventModel.collection.insertMany([
			{
				deliverAt: day("2026-01-24"),
				opensAt: day("2025-12-25"),
				signupOpensAt: day("2025-11-20"),
				status: "done",
				year: 2025,
			},
			{
				deliverAt: day("2025-01-24"),
				opensAt: day("2024-12-25"),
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
			["Advent Calendar 2026", day("2026-12-01").toISOString(), true],
		]);
		expect(pages[2]?.summary).toBe(
			"25 doors, one a day from 1 to 25 December: open each for a reward."
		);
		// Each has a picture of its own, and the web app has the file.
		const covers = [pages[0]?.cover?.url ?? "", pages[2]?.cover?.url ?? ""];
		expect(new Set(covers).size).toBe(2);
		for (const url of covers) {
			expect(url).toStartWith("/");
			expect(existsSync(join(WEB_PUBLIC, url))).toBe(true);
		}
	});

	test("an Advent calendar that went live late names its doors' days, and stops asking to open them after the last one", async () => {
		await AdventCalendarModel.collection.insertOne({
			doors: adventDoors(2026),
			liveAt: new Date("2026-12-10T03:20:00Z"),
			year: 2026,
		});
		const summaryAt = async (iso: string) => {
			await syncHypeRecords(new Date(iso));
			return (await rows()).map((r) => r.summary);
		};
		const open =
			"25 doors, one a day from 1 to 25 December: open each for a reward.";
		const over =
			"25 doors with a reward each, one a day from 1 to 25 December.";
		expect(await summaryAt("2026-12-10T04:00:00Z")).toEqual([open]);
		expect(await summaryAt("2026-12-25T23:59:59.999Z")).toEqual([open]);
		expect(await summaryAt("2026-12-26T00:00:00Z")).toEqual([over]);
		// The wall came down on 28 February; the past event stays.
		expect(await summaryAt("2027-03-01T00:00:00Z")).toEqual([over]);
	});

	test("a Secret Santa round says its gifts opened only once they have", async () => {
		await SecretSantaEventModel.collection.insertOne({
			deliverAt: day("2027-01-24"),
			opensAt: day("2026-12-25"),
			signupOpensAt: day("2026-11-20"),
			status: "active",
			year: 2026,
		});
		const summaryAt = async (now: Date) => {
			await syncHypeRecords(now);
			return (await rows()).map((r) => r.summary);
		};
		expect(await summaryAt(NOW)).toEqual([
			"The gift exchange of 2026: joining opened 20 November, gifts open 25 December.",
		]);
		expect(await summaryAt(day("2026-12-25"))).toEqual([
			"The gift exchange of 2026: joining opened 20 November, gifts opened 25 December.",
		]);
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

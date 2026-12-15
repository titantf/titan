// Legacy `unreleased` rows (archived by packages/migrate in
// `legacy_unreleased`) into UnreleasedEntry: a dry run writes nothing, a
// real run imports each row once with the old site's escaping undone, and a
// re-run creates nothing new and only updates rows whose legacy text changed.
// Runs on the test database only; never on prod.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/updates/legacy-unreleased.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { UPDATE_BODY_FORMAT } from "@hype/contracts/updates-limits";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const { mongoose, UnreleasedEntryModel } = await import("@hype/db");
const {
	importLegacyUnreleased,
	LEGACY_UNRELEASED,
	undoLegacyUnreleased,
	unreleasedSlug,
} = await import("./legacy-unreleased");

const archive = () => mongoose.connection.collection(LEGACY_UNRELEASED);

/** Archive rows in the shape the migration writes (camelCased columns). */
const FIXTURE = [
	{
		alias: "factions",
		content: "Clans, also known as guilds.\\nJoin one with friends.",
		end: "",
		legacyId: 1,
		name: "Factions",
		released: 0,
		start: "Q3 2020",
	},
	{
		alias: "",
		content: "It\\'s a party game: 4 doors, 8 players.",
		end: "TBA",
		legacyId: 2,
		name: "Choose the Door",
		released: 0,
		start: "",
	},
	{
		alias: "launcher",
		content: "Find servers and install content.",
		end: "2021",
		legacyId: 3,
		name: "Titan Hub",
		released: 1,
		start: "2020",
	},
	// the same alias as row 1: the slug gets the legacy id
	{
		alias: "Factions",
		content: "",
		end: "",
		legacyId: 4,
		name: "Factions 2",
		released: "0",
		start: "",
	},
	{ alias: "x", content: "no name", legacyId: 5, name: "  ", released: 0 },
	{ alias: "y", content: "no id", name: "Broken", released: 0 },
];

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase(mongoose.connection, [UnreleasedEntryModel]);
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await UnreleasedEntryModel.collection.deleteMany({});
	await archive().deleteMany({});
	await archive().insertMany(FIXTURE.map((row) => ({ ...row })));
});

describe("importLegacyUnreleased", () => {
	test("a dry run counts every row and writes nothing", async () => {
		const report = await importLegacyUnreleased({ dryRun: true });
		expect(report).toEqual({
			created: 4,
			dryRun: true,
			read: 6,
			released: 1,
			skipped: { invalid: 1, noName: 1 },
			unchanged: 0,
			updated: 0,
		});
		expect(await UnreleasedEntryModel.countDocuments()).toBe(0);
	});

	test("rows import once, unescaped, with unique slugs", async () => {
		const report = await importLegacyUnreleased();
		expect(report).toMatchObject({ created: 4, dryRun: false, read: 6 });
		const rows = await UnreleasedEntryModel.find().sort({ legacyId: 1 }).lean();
		expect(rows.map((r) => [r.legacyId, r.slug, r.name, r.released])).toEqual([
			[1, "factions", "Factions", false],
			[2, "choose-the-door", "Choose the Door", false],
			[3, "launcher", "Titan Hub", true],
			[4, "factions-4", "Factions 2", false],
		]);
		expect(rows[0]?.body).toEqual({
			format: UPDATE_BODY_FORMAT,
			text: "Clans, also known as guilds.\nJoin one with friends.",
		});
		expect(rows[0]?.startLabel).toBe("Q3 2020");
		expect(rows[1]?.body.text).toBe("It's a party game: 4 doors, 8 players.");
		expect(rows[1]?.endLabel).toBe("TBA");
	});

	test("a second run creates nothing and changes nothing", async () => {
		await importLegacyUnreleased();
		const before = await UnreleasedEntryModel.find().sort({ _id: 1 }).lean();
		const again = await importLegacyUnreleased();
		expect(again).toMatchObject({ created: 0, unchanged: 4, updated: 0 });
		expect(await UnreleasedEntryModel.find().sort({ _id: 1 }).lean()).toEqual(
			before
		);
	});

	test("undo deletes the imported rows only; a dry undo deletes nothing", async () => {
		await importLegacyUnreleased();
		const own = await UnreleasedEntryModel.create({
			body: { text: "" },
			name: "Hype's own row",
			slug: "hypes-own-row",
		});
		expect(await undoLegacyUnreleased({ dryRun: true })).toEqual({
			deleted: 4,
			dryRun: true,
		});
		expect(await UnreleasedEntryModel.countDocuments()).toBe(5);
		expect(await undoLegacyUnreleased()).toEqual({ deleted: 4, dryRun: false });
		const left = await UnreleasedEntryModel.find().lean();
		expect(left.map((r) => String(r._id))).toEqual([String(own._id)]);
	});

	test("a corrected legacy row updates in place and keeps its slug", async () => {
		await importLegacyUnreleased();
		await archive().updateOne(
			{ legacyId: 3 },
			{ $set: { alias: "hub", name: "Titan Hub launcher", released: 0 } }
		);
		const preview = await importLegacyUnreleased({ dryRun: true });
		expect(preview).toMatchObject({ created: 0, unchanged: 3, updated: 1 });
		expect(
			(await UnreleasedEntryModel.findOne({ legacyId: 3 }).lean())?.name
		).toBe("Titan Hub");

		await importLegacyUnreleased();
		const row = await UnreleasedEntryModel.findOne({ legacyId: 3 }).lean();
		expect(row).toMatchObject({
			name: "Titan Hub launcher",
			released: false,
			slug: "launcher",
		});
		expect(await UnreleasedEntryModel.countDocuments()).toBe(4);
	});

	test("markup in the legacy text is stored as text, never run", async () => {
		await archive().deleteMany({});
		await archive().insertOne({
			alias: "<script>alert(1)</script>",
			content: '<img src=x onerror="alert(1)">[b]bold[/b]',
			end: "",
			legacyId: 9,
			name: "<b>Bold</b> & co",
			released: 0,
			start: "",
		});
		await importLegacyUnreleased();
		const row = await UnreleasedEntryModel.findOne({ legacyId: 9 }).lean();
		// stored as written; the page renders it through the site's safe
		// rich text path, like the imported blog posts
		expect(row?.body.text).toBe('<img src=x onerror="alert(1)">[b]bold[/b]');
		expect(row?.slug).toBe("script-alert-1-script");
	});
});

describe("unreleasedSlug", () => {
	test("lower-case ASCII words, cut at a word", () => {
		expect(unreleasedSlug("Trading Cards Series 2 & 3")).toBe(
			"trading-cards-series-2-and-3"
		);
		expect(unreleasedSlug("Émote Royale!")).toBe("emote-royale");
		expect(unreleasedSlug("***")).toBe("");
		const long = unreleasedSlug("word ".repeat(30));
		expect(long.length).toBeLessThanOrEqual(64);
		expect(long.endsWith("-")).toBe(false);
	});
});

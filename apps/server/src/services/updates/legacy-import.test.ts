// Legacy public-tables importer: the columns it reads are the ones the old
// site's tables have (docs/legacy and the migration's schema dump), an
// export with any other table is refused, and rows import once with the old
// site's escaping undone. Runs on the test database only; never on prod.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/updates/legacy-import.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const {
	BlogPostModel,
	CalendarPostModel,
	EventModel,
	mongoose,
	PatchModel,
	UpdateEntryModel,
} = await import("@hype/db");
const {
	importLegacyPublic,
	LEGACY_PUBLIC_TABLES,
	legacyExportSchema,
	legacyText,
} = await import("./legacy-import");

const MODELS = [
	BlogPostModel,
	CalendarPostModel,
	EventModel,
	PatchModel,
	UpdateEntryModel,
];
const REPO = join(import.meta.dir, "../../../../..");
const LEGACY_DOCS = join(REPO, "docs/legacy/packages");
const LEGACY_SCHEMA_DUMP = join(
	REPO,
	"packages/migrate/scripts/legacy-schema.sql"
);
// docs/legacy and packages/migrate (the legacy MySQL schema) stay in the
// private tree and are not part of the open-source copy; where they are
// absent there is nothing to cross-check the importer's columns against.
const HAS_LEGACY_REFERENCE =
	existsSync(LEGACY_DOCS) && existsSync(LEGACY_SCHEMA_DUMP);

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase(mongoose.connection, MODELS);
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await Promise.all(MODELS.map((m) => m.collection.deleteMany({})));
});

/** Columns of each legacy table, from docs/legacy/packages/*.json. */
function documentedColumns(): Map<string, Set<string>> {
	const dir = LEGACY_DOCS;
	const columns = new Map<string, Set<string>>();
	for (const name of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
		const doc = JSON.parse(readFileSync(join(dir, name), "utf8")) as {
			tables?: Record<string, { columns?: Record<string, string> }>;
		};
		for (const [table, info] of Object.entries(doc.tables ?? {})) {
			columns.set(table, new Set(Object.keys(info.columns ?? {})));
		}
	}
	return columns;
}

/** Columns of each table in the migration's schema dump. */
function dumpColumns(table: string): Set<string> {
	const sql = readFileSync(LEGACY_SCHEMA_DUMP, "utf8");
	const start = sql.indexOf(`CREATE TABLE \`${table}\` (`);
	const body = sql.slice(start, sql.indexOf(") ENGINE", start));
	return new Set(
		[...body.matchAll(/^\s+`([a-z_]+)`/gm)].map((m) => m[1] as string)
	);
}

/** The columns the importer reads, per table. */
function readColumns(table: (typeof LEGACY_PUBLIC_TABLES)[number]): string[] {
	const tables = legacyExportSchema.shape.tables.shape;
	const { element } = tables[table].unwrap();
	return Object.keys(element.shape);
}

const at = (iso: string) => Math.floor(Date.parse(`${iso}T12:00:00Z`) / 1000);

describe("the export's shape", () => {
	test.skipIf(!HAS_LEGACY_REFERENCE)(
		"every column read exists in docs/legacy and in the schema dump",
		() => {
			const documented = documentedColumns();
			for (const table of LEGACY_PUBLIC_TABLES) {
				const read = readColumns(table);
				expect(read.length).toBeGreaterThan(0);
				for (const column of read) {
					expect({
						column,
						table,
						documented: documented.get(table)?.has(column),
					}).toEqual({
						column,
						documented: true,
						table,
					});
					expect({
						column,
						table,
						dumped: dumpColumns(table).has(column),
					}).toEqual({
						column,
						dumped: true,
						table,
					});
				}
			}
		}
	);

	test("an export holding any other table is refused", async () => {
		const refused = await Promise.allSettled(
			["user", "sessions", "orders", "promotion"].map((table) =>
				importLegacyPublic({ tables: { blog: [], [table]: [{ id: 1 }] } })
			)
		);
		expect(refused.map((r) => r.status)).toEqual([
			"rejected",
			"rejected",
			"rejected",
			"rejected",
		]);
		expect(await UpdateEntryModel.countDocuments({})).toBe(0);
	});

	test("the old site's escaping is undone", () => {
		expect(legacyText('Line one\\r\\nLine two\\nIt\\\'s \\"here\\"')).toBe(
			'Line one\nLine two\nIt\'s "here"'
		);
		expect(legacyText("a\r\nb")).toBe("a\nb");
	});
});

describe("importLegacyPublic", () => {
	const exportFile = {
		tables: {
			blog: [
				{
					banner: "https://titan.tf/img/blog/winter.png",
					content: "## Snow\\r\\n\\r\\nThe snow is back on every map.",
					date: at("2019-12-01"),
					id: 11,
					patch_id: 0,
					pinned: 0,
					steamid: "[U:1:2]",
					title: "Winter is here",
					visible: 1,
				},
				{
					content: "Not yet.",
					date: at("2019-12-02"),
					id: 12,
					title: "Draft",
					visible: 0,
				},
				{
					content: "",
					date: at("2019-12-03"),
					id: 13,
					title: "Empty",
					visible: 1,
				},
			],
			calendar: [
				{
					content: "All month long.",
					date: at("2019-11-01"),
					id: 3,
					title: "November",
					visible: 1,
				},
			],
			event: [
				{
					deleted: 0,
					description: "Bring friends.",
					id: 7,
					parent_id: 0,
					pending: 0,
					start: at("2019-10-31"),
					steamid: "0",
					title: "Scream Fortress",
				},
				{
					deleted: 0,
					description: "Mine.",
					id: 8,
					parent_id: 0,
					pending: 0,
					start: at("2019-10-30"),
					steamid: "[U:1:5]",
					title: "My party",
				},
				{
					deleted: 0,
					description: "Again.",
					id: 9,
					parent_id: 7,
					pending: 0,
					start: at("2019-11-07"),
					steamid: "0",
					title: "Scream Fortress",
				},
			],
			news: [
				{
					date: at("2018-06-01"),
					description: "New maps * today",
					expire: "2018-07-01",
					id: 21,
					link: "https://titan.tf/maps",
					message: "Maps!",
				},
			],
			patch: [
				{
					content: "- Faster\\n- Better",
					date: at("2019-06-01"),
					id: 31,
					number: "2.5",
					title: "Summer",
					visible: 1,
				},
			],
		},
	};

	test("public rows become legacy entries once; drafts, player events and repeats do not", async () => {
		const result = await importLegacyPublic(exportFile);
		expect(result).toMatchObject({
			created: 5,
			inHype: 0,
			read: 6,
			unchanged: 0,
		});
		expect(result.notImported).toEqual([
			{
				id: "blog-13",
				reason: "no title or no text",
				title: "Empty",
				url: "https://titan.tf/blog/13",
			},
		]);
		const rows = await UpdateEntryModel.find({}).sort({ date: 1 }).lean();
		expect(
			rows.map((r) => [r.title, r.type, r.source.id, r.source.url])
		).toEqual([
			["Maps!", "announcement", "news-21", "https://titan.tf/"],
			["Patch 2.5: Summer", "patch", "patch-31", "https://titan.tf/patch/2.5"],
			["Scream Fortress", "event", "event-7", "https://titan.tf/events/7"],
			["November", "event", "calendar-3", "https://titan.tf/calendar/3"],
			["Winter is here", "blog", "blog-11", "https://titan.tf/blog/11"],
		]);
		const [news, , scream, , winter] = rows;
		expect(winter?.body?.text).toBe(
			"## Snow\n\nThe snow is back on every map."
		);
		expect(winter?.cover?.url).toBe("https://titan.tf/img/blog/winter.png");
		expect(news?.body?.text).toBe(
			"New maps \\* today\n\n[https://titan.tf/maps](<https://titan.tf/maps>)"
		);
		expect(scream?.major).toBe(true);

		const again = await importLegacyPublic(exportFile);
		expect(again).toMatchObject({ created: 0, unchanged: 5, updated: 0 });
	});

	test("rows the legacy migration already brought into hype are left to the hype sync", async () => {
		await BlogPostModel.collection.insertOne({
			legacyId: 11,
			title: "Winter is here",
		});
		await EventModel.collection.insertOne({
			legacyId: 7,
			title: "Scream Fortress",
		});
		const result = await importLegacyPublic(exportFile);
		expect(result).toMatchObject({ created: 3, inHype: 2 });
		expect(
			await UpdateEntryModel.exists({ "source.id": "blog-11" })
		).toBeNull();
	});
});

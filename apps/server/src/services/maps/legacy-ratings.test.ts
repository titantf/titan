// Old site's map ratings (map_ratings.tsv) into MapRating and the maps'
// totals: a dry run writes nothing, a second run creates nothing and leaves
// every row and total as it was, ratings made in hype are kept, and the undo
// removes exactly the imported rows still holding the imported stars.
// Runs on the test database only; never on prod.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/maps/legacy-ratings.test.ts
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

const { MapEntryModel, MapRatingModel, mongoose, ProfileModel } = await import(
	"@hype/db"
);
const { importLegacyMapRatings, LEGACY_RATINGS_SOURCE, undoLegacyMapRatings } =
	await import("./legacy-ratings");

const P1 = "76561198000000001";
const P2 = "76561198000000002";
const P3 = "76561198000000003";
const P4 = "76561198000000004";
const P5 = "76561198000000005";

/** The export as `mysql --batch` writes it (here with a header line). */
const TSV = [
	"steamid\tmap\trating\trated",
	"STEAM_0:1:19867136\tCP_Badlands\t5\t2019-05-12", // P1, Steam2
	`${P2}\tcp_badlands\t3\t2020-01-01`,
	"[U:1:39734275]\tpl_upward\t4\tNULL", // P3, Steam3
	`${P2}\tcp_badlands\t4\t2021-06-01`, // newer row of P2: counts
	`${P4}\tcp_badlands\t2\t2018-01-01`, // P4 rated in hype already
	"junk\tcp_badlands\t5\t2019-01-01",
	`${P5}\t\t5\t2019-01-01`,
	`${P5}\tcp_badlands\t0\t2019-01-01`,
	`${P5}\tkoth_nomap\t1\t0000-00-00\r`, // no MapEntry
	"",
].join("\n");

const REPORT = {
	alreadyImported: 0,
	created: 4,
	duplicates: 1,
	existing: 1,
	invalid: { map: 1, stars: 1, steamId: 1 },
	maps: 3,
	noMapEntry: 1,
	read: 9,
	withUser: 1,
};

const P1_USER = new mongoose.Types.ObjectId();

const totals = async (name: string) =>
	(await MapEntryModel.findOne({ name }, { rating: 1 }).lean())?.rating;

const rows = () =>
	MapRatingModel.collection.find({}).sort({ mapName: 1, steamId: 1 }).toArray();

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase(mongoose.connection, [
		MapEntryModel,
		MapRatingModel,
		ProfileModel,
	]);
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await MapRatingModel.collection.deleteMany({});
	await MapEntryModel.collection.deleteMany({});
	await ProfileModel.collection.deleteMany({});
	await ProfileModel.collection.insertOne({ steamId: P1, userId: P1_USER });
	await MapEntryModel.create([
		{
			name: "cp_badlands",
			rating: { count: 1, distribution: [0, 0, 0, 0, 1], sum: 5 },
		},
		{ name: "pl_upward" },
	]);
	// P4's rating made in hype since cutover
	await MapRatingModel.create({
		mapName: "cp_badlands",
		ratedAt: new Date(),
		source: "web",
		stars: 5,
		steamId: P4,
	});
});

describe("importLegacyMapRatings", () => {
	test("a dry run counts like a real run and writes nothing", async () => {
		const before = await rows();
		const dry = await importLegacyMapRatings({ dryRun: true, text: TSV });
		expect(dry).toEqual({ ...REPORT, dryRun: true });
		expect(await rows()).toEqual(before);
		expect(await totals("cp_badlands")).toEqual({
			count: 1,
			distribution: [0, 0, 0, 0, 1],
			sum: 5,
		});

		const real = await importLegacyMapRatings({ text: TSV });
		expect(real).toEqual({ ...REPORT, dryRun: false });
	});

	test("rows import once with the maps' totals; hype's own rating is kept", async () => {
		await importLegacyMapRatings({ text: TSV });
		const got = await rows();
		expect(got.map((r) => [r.mapName, r.steamId, r.stars])).toEqual([
			["cp_badlands", P1, 5],
			["cp_badlands", P2, 4],
			["cp_badlands", P4, 5],
			["koth_nomap", P5, 1],
			["pl_upward", P3, 4],
		]);
		expect(got[0]).toMatchObject({
			importSource: LEGACY_RATINGS_SOURCE,
			importStars: 5,
			prompt: "ask",
			promptAt: null,
			ratedAt: new Date("2019-05-12T00:00:00.000Z"),
			source: "game",
			userId: P1_USER,
		});
		expect(got[1]?.userId).toBeNull();
		expect(got[2]).toMatchObject({ source: "web", stars: 5 });
		expect(got[2]?.importSource).toBeUndefined();
		expect(got[3]?.ratedAt).toBeNull();
		expect(got[4]?.ratedAt).toBeNull();
		// the model reads the imported rows like its own
		const p1 = await MapRatingModel.findOne({ steamId: P1 }).lean();
		expect(p1).toMatchObject({ mapName: "cp_badlands", stars: 5 });

		expect(await totals("cp_badlands")).toEqual({
			count: 3,
			distribution: [0, 0, 0, 1, 2],
			sum: 14,
		});
		expect(await totals("pl_upward")).toEqual({
			count: 1,
			distribution: [0, 0, 0, 1, 0],
			sum: 4,
		});
		expect(await MapEntryModel.countDocuments({ name: "koth_nomap" })).toBe(0);
	});

	test("a second run creates nothing and changes nothing", async () => {
		await importLegacyMapRatings({ text: TSV });
		const before = await rows();
		const badlands = await totals("cp_badlands");
		const upward = await totals("pl_upward");

		const second = await importLegacyMapRatings({ text: TSV });
		expect(second).toEqual({
			...REPORT,
			alreadyImported: 4,
			created: 0,
			dryRun: false,
			maps: 0,
			noMapEntry: 0,
			withUser: 0,
		});
		expect(await rows()).toEqual(before);
		expect(await totals("cp_badlands")).toEqual(badlands);
		expect(await totals("pl_upward")).toEqual(upward);
		expect(await MapRatingModel.countDocuments()).toBe(5);
	});
});

describe("undoLegacyMapRatings", () => {
	test("removes the imported rows and their totals; re-rated rows stay", async () => {
		await importLegacyMapRatings({ text: TSV });
		// P2 re-rated cp_badlands 4 → 2 in hype since
		await MapRatingModel.updateOne(
			{ mapName: "cp_badlands", steamId: P2 },
			{ ratedAt: new Date(), source: "game", stars: 2 }
		);
		await MapEntryModel.updateOne(
			{ name: "cp_badlands" },
			{
				$inc: {
					"rating.distribution.1": 1,
					"rating.distribution.3": -1,
					"rating.sum": -2,
				},
			}
		);
		const before = await rows();

		const dry = await undoLegacyMapRatings({ dryRun: true });
		expect(dry).toEqual({ changed: 1, deleted: 3, dryRun: true, maps: 3 });
		expect(await rows()).toEqual(before);

		const undo = await undoLegacyMapRatings();
		expect(undo).toEqual({ changed: 1, deleted: 3, dryRun: false, maps: 3 });
		const left = await rows();
		expect(left.map((r) => [r.mapName, r.steamId, r.stars])).toEqual([
			["cp_badlands", P2, 2],
			["cp_badlands", P4, 5],
		]);
		expect(await totals("cp_badlands")).toEqual({
			count: 2,
			distribution: [0, 1, 0, 0, 1],
			sum: 7,
		});
		expect(await totals("pl_upward")).toEqual({
			count: 0,
			distribution: [0, 0, 0, 0, 0],
			sum: 0,
		});

		expect(await undoLegacyMapRatings()).toEqual({
			changed: 1,
			deleted: 0,
			dryRun: false,
			maps: 0,
		});
	});
});

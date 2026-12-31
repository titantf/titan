// The picture walls' rows: add (idempotent per set and key), hide, the
// public read (pages by cursor, year filter, totals) and the archive import.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/gallery/images.test.ts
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

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { GalleryImageModel, mongoose } = await import("@hype/db");
// Opens the test database (src/services.ts).
await import("../../services");
const {
	addGalleryImage,
	decodeCursor,
	encodeCursor,
	hideGalleryImage,
	listGallery,
	unhideGalleryImage,
} = await import("./images");
const { importGalleryArchive, importGalleryManifest } = await import(
	"./images-import"
);
const { wallDate } = await import("./submissions-year");

const ACTOR = "0123456789abcdef01234567";
const hex = (n: number) => n.toString(16).padStart(12, "0");
const picture = (n: number, takenAt: string, set = "weare" as const) => ({
	color: "#334455",
	ext: "jpg",
	height: 1080,
	key: hex(n),
	name: `${20_200_101_000_000 + n}_1.jpg`,
	set,
	source: "archive" as const,
	takenAt,
	width: 1920,
});

beforeAll(async () => {
	await resetTestDatabase();
});
beforeEach(async () => {
	await GalleryImageModel.deleteMany({});
});
afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("addGalleryImage", () => {
	test("adds once per set and key; the second add returns the same row", async () => {
		const first = await addGalleryImage(picture(1, "2021-01-02T03:04:05Z"));
		const again = await addGalleryImage(picture(1, "2021-01-02T03:04:05Z"));
		expect(first.created).toBe(true);
		expect(again).toEqual({ created: false, id: first.id });
		// The same file on the other wall is its own picture.
		const other = await addGalleryImage(
			picture(1, "2021-01-02T03:04:05Z", "history" as "weare")
		);
		expect(other.id).not.toBe(first.id);
		expect(await GalleryImageModel.countDocuments()).toBe(2);
	});

	test("refuses a bad key, colour or file type", async () => {
		await expect(
			addGalleryImage({ ...picture(2, "2021-01-01T00:00:00Z"), key: "XYZ" })
		).rejects.toThrow();
		await expect(
			addGalleryImage({ ...picture(2, "2021-01-01T00:00:00Z"), color: "red" })
		).rejects.toThrow();
		await expect(
			addGalleryImage({ ...picture(2, "2021-01-01T00:00:00Z"), ext: "svg" })
		).rejects.toThrow();
	});

	test("keeps the credit of a submission", async () => {
		await addGalleryImage({
			...picture(3, "2022-02-02T00:00:00Z"),
			credit: { name: "Pyro Main", userId: ACTOR },
			map: "pl_upward",
			source: "submission",
		});
		const page = await listGallery("weare", { limit: 10 });
		expect(page.images[0]?.credit).toEqual({
			name: "Pyro Main",
			userId: ACTOR,
		});
		expect(page.images[0]?.map).toBe("pl_upward");
	});
});

describe("hideGalleryImage", () => {
	test("takes a picture off the wall once; unhide puts it back", async () => {
		const { id } = await addGalleryImage(picture(4, "2020-05-05T00:00:00Z"));
		expect(await hideGalleryImage(id, ACTOR)).toBe(true);
		expect(await hideGalleryImage(id, ACTOR)).toBe(false);
		expect((await listGallery("weare", { limit: 10 })).total).toBe(0);
		const row = await GalleryImageModel.findById(id).lean();
		expect(row?.hiddenBy?.toString()).toBe(ACTOR);
		expect(await unhideGalleryImage(id)).toBe(true);
		expect((await listGallery("weare", { limit: 10 })).total).toBe(1);
	});

	test("false for an unknown or malformed id", async () => {
		expect(await hideGalleryImage(ACTOR, ACTOR)).toBe(false);
		expect(await hideGalleryImage("nope", ACTOR)).toBe(false);
	});
});

describe("listGallery", () => {
	test("newest first in pages; the cursor continues without gaps or repeats", async () => {
		// 7 pictures, two with the same time (the id breaks the tie).
		const times = [
			"2017-03-01T00:00:00Z",
			"2020-06-01T00:00:00Z",
			"2020-06-01T00:00:00Z",
			"2021-01-01T00:00:00Z",
			"2021-07-01T00:00:00Z",
			"2022-05-16T04:08:00Z",
			"2019-09-09T09:09:09Z",
		];
		for (const [n, time] of times.entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: fixed order of ids
			await addGalleryImage(picture(n + 10, time));
		}
		const seen: string[] = [];
		let cursor: string | undefined;
		do {
			// biome-ignore lint/performance/noAwaitInLoops: pages follow each other
			const page = await listGallery("weare", { cursor, limit: 3 });
			expect(page.total).toBe(7);
			seen.push(...page.images.map((image) => image.date));
			cursor = page.nextCursor ?? undefined;
		} while (cursor);
		expect(seen).toHaveLength(7);
		expect(seen).toEqual(
			times
				.map((t) => new Date(t).toISOString())
				.toSorted()
				.toReversed()
		);
		const first = await listGallery("weare", { limit: 100 });
		expect(first.years).toEqual({
			"2017": 1,
			"2019": 1,
			"2020": 2,
			"2021": 2,
			"2022": 1,
		});
		expect(first.from).toBe("2017-03-01T00:00:00.000Z");
		expect(first.to).toBe("2022-05-16T04:08:00.000Z");
		expect(first.nextCursor).toBeNull();
		expect(new Set(first.images.map((i) => i.id)).size).toBe(7);
	});

	test("year filter keeps the set totals", async () => {
		await addGalleryImage(picture(30, "2020-12-31T23:59:59Z"));
		await addGalleryImage(picture(31, "2021-01-01T00:00:00Z"));
		const page = await listGallery("weare", { limit: 10, year: 2021 });
		expect(page.images.map((i) => i.id)).toEqual([hex(31)]);
		expect(page.total).toBe(2);
	});

	test("a post of the new year, accepted before it starts in UTC, is filed under it", async () => {
		const sent = new Date("2026-12-31T17:00:00Z");
		const accepted = new Date("2026-12-31T18:00:00Z");
		const row = { createdAt: sent, takenAt: sent };
		await addGalleryImage({
			...picture(32, "2026-12-31T17:00:00Z"),
			...wallDate(row, 2027, accepted),
		});
		const page = await listGallery("weare", { limit: 10, year: 2027 });
		expect(page.images).toMatchObject([{ id: hex(32), year: 2027 }]);
		expect(page.years).toEqual({ "2027": 1 });
		// A year that is over still ends with its last moment.
		expect(wallDate(row, 2019, accepted)).toEqual({
			takenAt: new Date("2019-12-31T23:59:59Z"),
			year: 2019,
		});
	});

	test("a map's gallery counts and lists that map alone (#426)", async () => {
		const add = (n: number, map: string, set: "maps" | "weare" = "maps") =>
			addGalleryImage({
				...picture(n, "2021-01-01T00:00:00Z"),
				map,
				set,
			});
		await add(50, "pl_upward");
		await add(51, "koth_harvest_final");
		await add(52, "pl_upward", "weare");
		const page = await listGallery("maps", { limit: 10, map: "PL_Upward" });
		expect(page).toMatchObject({ set: "maps", total: 1 });
		expect(page.images.map((i) => i.id)).toEqual([hex(50)]);
	});

	test("an empty wall", async () => {
		const page = await listGallery("history", { limit: 10 });
		expect(page).toMatchObject({
			from: null,
			images: [],
			nextCursor: null,
			to: null,
			total: 0,
			years: {},
		});
	});

	test("cursor round trip; a junk cursor is refused (#4179)", () => {
		const cursor = { id: ACTOR, time: Date.UTC(2021, 0, 1) };
		expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
		expect(decodeCursor(undefined)).toBeNull();
		for (const junk of ["zz", "zz_1", `_${ACTOR}`, `zzzzzzzzzzzz_${ACTOR}`]) {
			expect(() => decodeCursor(junk)).toThrow("Invalid pagination cursor");
		}
	});
});

describe("archive import", () => {
	const manifest = {
		images: [
			{ ...picture(40, "2020-01-01T00:00:00Z"), size: 1000 },
			{ ...picture(41, "2021-01-01T00:00:00Z"), size: 2000 },
		].map(({ set: _set, source: _source, ...row }) => row),
		set: "weare",
		version: 1,
	};

	test("adds every row once; a re-run keeps hidden pictures hidden", async () => {
		expect(await importGalleryManifest(manifest)).toEqual({
			added: 2,
			set: "weare",
			total: 2,
			updated: 0,
		});
		const row = await GalleryImageModel.findOne({ key: hex(40) }).lean();
		await hideGalleryImage(String(row?._id), ACTOR);
		const again = await importGalleryManifest(manifest);
		expect(again.added).toBe(0);
		expect(await GalleryImageModel.countDocuments()).toBe(2);
		expect((await listGallery("weare", { limit: 10 })).total).toBe(1);
	});

	test("downloads each set's manifest and refuses one for another set", async () => {
		const asked: string[] = [];
		const fetcher = ((url: string) => {
			asked.push(url);
			return Promise.resolve(Response.json(manifest));
		}) as unknown as typeof fetch;
		const results = await importGalleryArchive({
			base: "https://media.example/gallery",
			fetcher,
			sets: ["weare"],
		});
		expect(asked).toEqual([
			"https://media.example/gallery/weare/manifest.json",
		]);
		expect(results[0]?.total).toBe(2);
		await expect(
			importGalleryArchive({ fetcher, sets: ["history"] })
		).rejects.toThrow("manifest is for");
	});

	test("a bad manifest writes nothing", async () => {
		await expect(
			importGalleryManifest({ ...manifest, images: [{ key: "x" }] })
		).rejects.toThrow();
		expect(await GalleryImageModel.countDocuments()).toBe(0);
	});
});

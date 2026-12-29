// The published We Are Titan pack follows the wall (local replica set,
// throwaway database; no picture is downloaded).
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/content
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

const { ContentPackModel, createDb, GalleryImageModel, mongoose } =
	await import("@hype/db");
const { getManifest, publishPack, unpublishPack } = await import("./store");
const { WEARE_PACK, weareOriginalUrl, wearePackFiles, wearePackInput } =
	await import("./weare-pack");
const { rebuildWearePack } = await import("./weare-rebuild");

const keyOf = (n: number) => n.toString(16).padStart(12, "0");
const shaOf = (key: string) => key.padStart(64, "a");
const TAKEN = new Date("2019-05-04T12:00:00Z");

const picture = (n: number) => ({
	ext: "jpg",
	key: keyOf(n),
	name: `${n}.jpg`,
	takenAt: TAKEN,
});
const numbers = (count: number) => Array.from({ length: count }, (_, i) => i);

const hang = (from: readonly number[]) =>
	GalleryImageModel.insertMany(
		from.map((n) => ({
			...picture(n),
			height: 720,
			set: "weare" as const,
			source: "archive" as const,
			width: 1280,
		}))
	);

const publishWith = (from: readonly number[]) => {
	const pictures = from.map(picture);
	const hashes = Object.fromEntries(
		pictures.map(({ key }) => [key, { sha256: shaOf(key), size: 10 }])
	);
	return publishPack(wearePackInput(wearePackFiles(pictures, hashes)));
};

/** Answers for every picture's address and keeps what was asked for. */
function reader(broken: readonly number[] = []) {
	const asked: string[] = [];
	return {
		asked,
		hash: async (url: string) => {
			await Promise.resolve();
			asked.push(url);
			const key = url.slice(url.lastIndexOf("/") + 1, url.lastIndexOf("."));
			if (broken.some((n) => keyOf(n) === key)) {
				throw new Error("HTTP 404");
			}
			return { md5: key.padEnd(32, "0"), sha256: shaOf(key), size: 20 };
		},
	};
}

const packed = async () =>
	(await getManifest(WEARE_PACK.key))?.files.map((file) => file.path);
const pathOf = (n: number) => `2019/2019-05-04 ${keyOf(n)}.jpg`;

beforeAll(async () => {
	await createDb({ DATABASE_URL: SERVER_TEST_DB_URL, NODE_ENV: "test" });
	await resetTestDatabase();
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		ContentPackModel.deleteMany({}),
		GalleryImageModel.deleteMany({}),
	]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("rebuildWearePack", () => {
	test("adds the new pictures, reads only those, drops the hidden ones", async () => {
		await publishWith([1, 2]);
		await hang([1, 2, 3]);
		await GalleryImageModel.updateOne({ key: keyOf(2) }, { hidden: true });
		const { asked, hash } = reader();
		expect(await rebuildWearePack({ hash })).toMatchObject({
			added: 1,
			gone: 1,
			pictures: 2,
			state: "published",
		});
		expect(asked).toEqual([weareOriginalUrl(picture(3))]);
		expect(await packed()).toEqual([pathOf(1), pathOf(3)]);
		// The same wall again: nothing to do.
		expect(await rebuildWearePack({ hash })).toEqual({
			pictures: 2,
			state: "same",
		});
		expect(asked).toHaveLength(1);
	});

	test("a picture that can't be read, or is another file: the pack stays", async () => {
		await publishWith([1]);
		await hang([1, 2, 3]);
		expect(await rebuildWearePack({ hash: reader([3]).hash })).toEqual({
			failed: [keyOf(3)],
			state: "failed",
		});
		const other = async () => {
			await Promise.resolve();
			return { md5: "f".repeat(32), sha256: shaOf("f"), size: 1 };
		};
		expect(await rebuildWearePack({ hash: other })).toMatchObject({
			failed: [keyOf(2), keyOf(3)],
			state: "failed",
		});
		expect(await packed()).toEqual([pathOf(1)]);
	});

	test("a video on the wall stays out and does not stop the pack", async () => {
		await publishWith([1, 2]);
		await hang([1, 2, 3]);
		await GalleryImageModel.updateOne({ key: keyOf(2) }, { hidden: true });
		await GalleryImageModel.create({
			...picture(4),
			ext: "webp",
			height: 720,
			set: "weare",
			source: "submission",
			video: { bytes: 10, seconds: 5 },
			width: 1280,
		});
		// The key of a video is not the start of its still's MD5.
		const { asked, hash } = reader([4]);
		expect(await rebuildWearePack({ hash })).toMatchObject({
			added: 1,
			gone: 1,
			pictures: 2,
			state: "published",
		});
		expect(asked).toEqual([weareOriginalUrl(picture(3))]);
		expect(await packed()).toEqual([pathOf(1), pathOf(3)]);
	});

	test("many pictures gone at once, or all of them: staff have to look", async () => {
		await publishWith(numbers(40));
		await hang(numbers(14));
		const { hash } = reader();
		expect(await rebuildWearePack({ hash })).toEqual({
			gone: 26,
			pictures: 14,
			state: "held",
		});
		expect(await packed()).toHaveLength(40);
		await publishWith([1]);
		await GalleryImageModel.deleteMany({});
		expect((await rebuildWearePack({ hash })).state).toBe("held");
	});

	test("no pack, or one staff hid: nothing is published", async () => {
		await hang([1, 2]);
		const { asked, hash } = reader();
		expect(await rebuildWearePack({ hash })).toEqual({ state: "skipped" });
		await publishWith([1]);
		await unpublishPack(WEARE_PACK.key);
		expect(await rebuildWearePack({ hash })).toEqual({ state: "skipped" });
		// Hidden while a new picture is read: it stays hidden.
		await publishWith([1]);
		const hiding = async (url: string) => {
			await unpublishPack(WEARE_PACK.key);
			return await hash(url);
		};
		expect(await rebuildWearePack({ hash: hiding })).toEqual({
			state: "skipped",
		});
		expect(await packed()).toBeUndefined();
		expect(asked).toHaveLength(1);
	});
});

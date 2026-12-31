// The small copies of profile backgrounds on other sites (#1459): what is
// copied and what is not, and GET /api/social/profiles/:steamId/background/:file
// (who may see it, what is kept, and where a picture without a copy comes from).
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	spyOn,
	test,
} from "bun:test";
import {
	backgroundCopyFile,
	backgroundCopyPath,
} from "@hype/contracts/background-copy";
import { mongoose, ProfileModel } from "@hype/db";
import { Image } from "bun";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import {
	animatedWebp,
	NOT_PICTURES,
	png,
	webp,
} from "../page-background/testing/pictures";
import {
	backgroundCopies,
	COPY_WIDTH,
	createBackgroundCopies,
	MISS_TTL_MS,
} from "./background-copy";

const PICTURE = "https://pictures.example/a.png";

/** Copies of a site that answers `body`, or not at all, and what it was asked. */
function copiesOf(body: Uint8Array | null) {
	const asked: string[] = [];
	const clock = { now: 1_000_000 };
	const copies = createBackgroundCopies({
		fetch: ({ url }) => {
			asked.push(url);
			return body
				? Promise.resolve({
						body: Buffer.from(body),
						contentType: "image/png",
						etag: null,
						lastModified: null,
						notModified: false,
						url,
					})
				: Promise.reject(new Error("no answer"));
		},
		now: () => clock.now,
	});
	return { asked, clock, copies };
}

const sizeOf = async (copy: Uint8Array | null) => {
	const { format, height, width } = await new Image(
		copy ?? new Uint8Array()
	).metadata();
	return { format, height, width };
};

describe("the copy", () => {
	test("a wide picture becomes a WebP of a phone's width", async () => {
		const { copies } = copiesOf(png(2048, 512));
		expect(await sizeOf(await copies.copyOf(PICTURE))).toEqual({
			format: "webp",
			height: COPY_WIDTH / 4,
			width: COPY_WIDTH,
		});
	});

	test("a small picture keeps its size", async () => {
		const { copies } = copiesOf(await webp(300, 100));
		expect(await sizeOf(await copies.copyOf(PICTURE))).toEqual({
			format: "webp",
			height: 100,
			width: 300,
		});
	});

	test("the other site is asked once, also by many at the same time", async () => {
		const { asked, copies } = copiesOf(png(64, 64));
		const [first, second] = await Promise.all([
			copies.copyOf(PICTURE),
			copies.copyOf(PICTURE),
		]);
		expect(first).not.toBeNull();
		expect(second).toBe(first);
		expect(await copies.copyOf(PICTURE)).toBe(first);
		expect(asked).toEqual([PICTURE]);
	});

	test("no copy of what moves or is no picture", async () => {
		for (const body of [
			png(64, 64, { animated: true }),
			animatedWebp(),
			...NOT_PICTURES.map(({ bytes }) => bytes),
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one picture after the other
			expect(await copiesOf(body).copies.copyOf(PICTURE)).toBeNull();
		}
	});

	test("a site that does not answer is left alone for a while", async () => {
		const { asked, clock, copies } = copiesOf(null);
		expect(await copies.copyOf(PICTURE)).toBeNull();
		expect(await copies.copyOf(PICTURE)).toBeNull();
		expect(asked).toHaveLength(1);
		clock.now += MISS_TTL_MS;
		expect(await copies.copyOf(PICTURE)).toBeNull();
		expect(asked).toHaveLength(2);
	});
});

describe("the address of a copy", () => {
	const STEAM = "76561198300000001";
	const owner = new mongoose.Types.ObjectId();
	const file = backgroundCopyPath(STEAM, PICTURE) ?? "";
	let app: Hono<AppEnv>;

	beforeAll(async () => {
		await mongoose.connect(SERVER_TEST_DB_URL);
		await resetTestDatabase();
		// Imported after the file's own connection: lib/http opens the app's
		// database connection on import when there is none.
		const { noStoreByDefault, onError } = await import("../../lib/http");
		const { profileBackgroundRoutes } = await import(
			"../../routes/social/profile-background"
		);
		app = new Hono<AppEnv>();
		app.use(noStoreByDefault);
		app.use(async (c, next) => {
			const id = c.req.header("x-test-user");
			c.set(
				"user",
				id
					? ({ id, role: "user" } as unknown as NonNullable<
							AppEnv["Variables"]["user"]
						>)
					: null
			);
			await next();
		});
		app.route("/api/social/profiles", profileBackgroundRoutes);
		app.onError(onError);
	}, 60_000);

	beforeEach(async () => {
		await ProfileModel.collection.deleteMany({});
	});

	afterEach(() => {
		copyOf?.mockRestore();
		copyOf = null;
	});

	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	});

	let copyOf: ReturnType<
		typeof spyOn<typeof backgroundCopies, "copyOf">
	> | null = null;
	/** What the API can make of the picture: these bytes, or no copy. */
	const answers = (copy: Uint8Array | null) => {
		copyOf = spyOn(backgroundCopies, "copyOf").mockResolvedValue(copy);
		return copyOf;
	};

	const player = (background: string, privateProfile = false) =>
		ProfileModel.create({
			background,
			name: "Heavy",
			settings: { privateProfile },
			steamId: STEAM,
			userId: owner,
		});

	const get = async (path: string, headers: Record<string, string> = {}) =>
		await app.request(path, { headers });

	test("the copy of the saved background is kept for a year", async () => {
		await player(PICTURE);
		const bytes = await webp(8, 8);
		const made = answers(bytes);
		const res = await get(file);
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toBe("image/webp");
		expect(res.headers.get("cache-control")).toBe(
			"public, max-age=31536000, immutable"
		);
		expect(res.headers.get("x-content-type-options")).toBe("nosniff");
		expect(new Uint8Array(await res.arrayBuffer())).toEqual(
			new Uint8Array(bytes)
		);
		expect(made).toHaveBeenCalledWith(PICTURE);
	});

	test("nothing but the background the player has now is asked for", async () => {
		await player(PICTURE);
		const made = answers(await webp(8, 8));
		const other = backgroundCopyFile("https://pictures.example/b.png");
		for (const path of [
			`/api/social/profiles/${STEAM}/background/${other}`,
			`/api/social/profiles/76561198300000002/background/${backgroundCopyFile(PICTURE)}`,
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one address after the other
			const res = await get(path, { "sec-fetch-dest": "image" });
			expect(res.status).toBe(404);
			expect(res.headers.get("cache-control")).toBe("private, no-store");
		}
		expect(made).not.toHaveBeenCalled();
	});

	test("our own pictures have no copy here", async () => {
		const own = "https://media.titan.tf/uploads/a.webp";
		await player(own);
		const made = answers(await webp(8, 8));
		const res = await get(
			`/api/social/profiles/${STEAM}/background/${backgroundCopyFile(own)}`
		);
		expect(res.status).toBe(404);
		expect(made).not.toHaveBeenCalled();
	});

	test("a private profile's copy is for its player alone, and nobody keeps it", async () => {
		await player(PICTURE, true);
		answers(await webp(8, 8));
		expect((await get(file)).status).toBe(404);
		const mine = await get(file, { "x-test-user": String(owner) });
		expect(mine.status).toBe(200);
		expect(mine.headers.get("cache-control")).toBe("private, no-store");
	});

	test("without a copy a picture comes from its own site, and a page goes nowhere", async () => {
		await player(PICTURE);
		answers(null);
		const picture = await get(file, { "sec-fetch-dest": "image" });
		expect(picture.status).toBe(302);
		expect(picture.headers.get("location")).toBe(PICTURE);
		expect(picture.headers.get("cache-control")).toBe("private, no-store");
		for (const headers of [{}, { "sec-fetch-dest": "document" }]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after the other
			const page = await get(file, headers as Record<string, string>);
			expect(page.status).toBe(404);
			expect(page.headers.get("location")).toBeNull();
		}
	});
});

// GET /api/gallery/:set over HTTP: public, cached, validated.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/routes/gallery.routes.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.CLIENT_IP_HEADER = "x-real-ip";

const { mongoose } = await import("@hype/db");
const { createApp } = await import("../app");
const { addGalleryImage } = await import("../services/gallery/images");

type Page = import("@hype/contracts/gallery").GalleryPage;

const app = createApp();
let ip = 0;
const get = (path: string) => {
	ip += 1;
	return app.request(path, { headers: { "x-real-ip": `10.47.0.${ip % 250}` } });
};

beforeAll(async () => {
	await resetTestDatabase();
	for (let n = 0; n < 3; n += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: three rows
		await addGalleryImage({
			color: "#102030",
			ext: "png",
			height: 900,
			key: `aaaaaaaaaaa${n}`,
			name: `Movie Night ${n}.png`,
			set: "history",
			source: "archive",
			takenAt: `2020-0${n + 1}-01T00:00:00Z`,
			width: 1600,
		});
	}
});
afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("GET /api/gallery/:set", () => {
	test("a page of the wall, newest first, cached for everybody", async () => {
		const res = await get("/api/gallery/history?limit=2");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toContain("public");
		const body = (await res.json()) as Page;
		expect(body.total).toBe(3);
		expect(body.images.map((i) => i.id)).toEqual([
			"aaaaaaaaaaa2",
			"aaaaaaaaaaa1",
		]);
		const next = await get(
			`/api/gallery/history?limit=2&cursor=${body.nextCursor}`
		);
		const rest = (await next.json()) as Page;
		expect(rest.images.map((i) => i.id)).toEqual(["aaaaaaaaaaa0"]);
		expect(rest.nextCursor).toBeNull();
	});

	test("an unknown wall or a bad query is a 400", async () => {
		expect((await get("/api/gallery/secret")).status).toBe(400);
		expect((await get("/api/gallery/weare?limit=5000")).status).toBe(400);
		expect((await get("/api/gallery/weare?cursor=a/b")).status).toBe(400);
	});

	test("a cursor it can't read is a 400, not the first page or a 500 (#4179)", async () => {
		for (const cursor of ["abc", "zzzzzzzzzzzz_0123456789abcdef01234567"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one read at a time
			const res = await get(`/api/gallery/history?cursor=${cursor}`);
			expect(res.status).toBe(400);
			expect(await res.json()).toMatchObject({
				error: { code: "INVALID_CURSOR" },
			});
		}
	});

	test("maps: one map with map=, which must look like a map's name", async () => {
		const res = await get("/api/gallery/maps?map=pl_upward&order=added");
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			images: [],
			set: "maps",
			total: 0,
		});
		expect((await get("/api/gallery/maps?map=../x")).status).toBe(400);
	});

	test("the other wall is empty", async () => {
		const body = await (await get("/api/gallery/weare")).json();
		expect(body).toMatchObject({ images: [], total: 0 });
	});
});

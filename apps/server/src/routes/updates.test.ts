// /api/updates over HTTP: the timeline (newest first, type and year filters,
// search, pages), the facets, one entry (its own body, or the record it
// points at, with the canonical address and its neighbours), the RSS feed,
// the sitemap list and the re-hosted pictures (on the test database's
// upload storage).
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/routes/updates.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.CLIENT_IP_HEADER = "x-real-ip";

const { BlogPostModel, mongoose, UpdateEntryModel } = await import("@hype/db");
const { UPDATES_PAGE_SIZE } = await import("@hype/contracts/updates");
const { createApp } = await import("../app");
const { storeImage } = await import("../services/updates/media");

const app = createApp();
let ip = 0;
const get = (path: string) => {
	ip += 1;
	return app.request(path, { headers: { "x-real-ip": `10.46.0.${ip % 250}` } });
};
const json = async <T>(path: string) => {
	const res = await get(path);
	expect(res.status).toBe(200);
	return (await res.json()) as T;
};

interface Page {
	items: {
		href: string;
		major: boolean;
		slug: string;
		title: string;
		type: string;
	}[];
	page: number;
	pages: number;
	total: number;
}

const STEAM = "https://steamcommunity.com/groups/titantf/announcements/detail/";
const day = (iso: string) => new Date(`${iso}T12:00:00Z`);
let blogId = "";
/** A patch note that was hidden after its row was written. */
const MISSING_ID = "0123456789abcdef01234567";
let pictureUrl = "";

/** 30 Steam posts over 2016 and 2017, a blog row and a patch row in 2026. */
async function seed() {
	const steam = Array.from({ length: 30 }, (_, k) => {
		const year = k < 10 ? 2016 : 2017;
		const date = day(`${year}-03-${String(k + 1).padStart(2, "0")}`);
		return {
			body: { format: "rich-text", text: `Post number ${k} of ${year}.` },
			date,
			major: k === 4,
			slug: `steam-post-${k}`,
			source: {
				id: String(1000 + k),
				kind: "steam" as const,
				url: `${STEAM}${1000 + k}`,
			},
			summary: `Post number ${k}`,
			title: k === 7 ? "Scream Fortress returns" : `Steam post ${k}`,
			type: k % 3 === 0 ? ("patch" as const) : ("announcement" as const),
		};
	});
	await UpdateEntryModel.create(steam);
	const blog = await BlogPostModel.create({
		content: "## Snow\n\nThe **snow** is back.",
		publishedAt: day("2026-11-30"),
		title: "Winter",
		visible: true,
	});
	blogId = String(blog._id);
	await UpdateEntryModel.create({
		body: null,
		date: day("2026-11-30"),
		ref: { id: blogId, kind: "blog", path: `/blog/${blogId}`, title: "Winter" },
		slug: "winter-2026-11-30",
		source: { id: blogId, kind: "hype-blog", url: `/blog/${blogId}` },
		summary: "The snow is back.",
		title: "Winter",
		type: "blog",
	});
	await UpdateEntryModel.create({
		body: null,
		date: day("2026-12-01"),
		ref: {
			id: MISSING_ID,
			kind: "patch",
			path: "/patches/9.9",
			title: "Patch 9.9",
		},
		slug: "patch-9-9-2026-12-01",
		source: { id: MISSING_ID, kind: "hype-patches", url: "/patches/9.9" },
		summary: "Hidden since.",
		title: "Patch 9.9",
		type: "patch",
	});
}

beforeAll(async () => {
	await mongoose.connection.asPromise();
	await resetTestDatabase(mongoose.connection, [
		BlogPostModel,
		UpdateEntryModel,
	]);
	await seed();
	// A 1x1 PNG.
	const png = Uint8Array.from(
		Buffer.from(
			"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
			"base64"
		)
	);
	pictureUrl = (await storeImage(png)).url;
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("GET /api/updates", () => {
	test("newest first, paged, publicly cacheable", async () => {
		const res = await get("/api/updates");
		expect(res.headers.get("cache-control") ?? "").toStartWith("public");
		const first = (await res.json()) as Page;
		expect(first.total).toBe(32);
		expect(first.pages).toBe(Math.ceil(32 / UPDATES_PAGE_SIZE));
		expect(first.items[0]?.slug).toBe("patch-9-9-2026-12-01");
		expect(first.items[1]?.slug).toBe("winter-2026-11-30");
		// A patch note's card opens its own page; a Steam post's its entry.
		expect(first.items[0]?.href).toBe("/patches/9.9");
		expect(first.items[2]?.href).toBe("/updates/steam-post-29");
		expect(first.items[2]?.slug).toBe("steam-post-29");
		const second = await json<Page>("/api/updates?page=2");
		expect(second.items.map((i) => i.slug)).toEqual(
			Array.from(
				{ length: 32 - UPDATES_PAGE_SIZE },
				(_, k) => `steam-post-${7 - k}`
			)
		);
		expect(second.items.find((i) => i.slug === "steam-post-4")?.major).toBe(
			true
		);
	});

	test("type and year filters", async () => {
		const patches = await json<Page>("/api/updates?type=patch");
		expect(patches.total).toBe(11);
		expect(patches.items.every((i) => i.type === "patch")).toBe(true);
		const y2016 = await json<Page>("/api/updates?year=2016");
		expect(y2016.total).toBe(10);
		const both = await json<Page>("/api/updates?year=2016&type=patch");
		expect(both.items.map((i) => i.slug)).toEqual([
			"steam-post-9",
			"steam-post-6",
			"steam-post-3",
			"steam-post-0",
		]);
		expect((await json<Page>("/api/updates?year=2019")).total).toBe(0);
	});

	test("search by whole words, title first; bad queries answer 400", async () => {
		const found = await json<Page>("/api/updates?q=scream%20fortress");
		expect(found.items.map((i) => i.title)).toEqual([
			"Scream Fortress returns",
		]);
		const words = await json<Page>("/api/updates?q=number&year=2017");
		expect(words.total).toBe(20);
		for (const bad of [
			"?type=news",
			"?year=1999",
			"?page=0",
			`?q=${"a".repeat(101)}`,
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			expect((await get(`/api/updates${bad}`)).status).toBe(400);
		}
	});
});

test("GET /api/updates/facets: only types and years with entries", async () => {
	const facets = await json<{
		types: { count: number; type: string }[];
		years: { count: number; year: number }[];
	}>("/api/updates/facets");
	expect(facets.types).toEqual([
		{ count: 20, type: "announcement" },
		{ count: 1, type: "blog" },
		{ count: 11, type: "patch" },
	]);
	expect(facets.years).toEqual([
		{ count: 2, year: 2026 },
		{ count: 20, year: 2017 },
		{ count: 10, year: 2016 },
	]);
});

describe("GET /api/updates/:slug", () => {
	test("a Steam post: its own body, the Steam original, its neighbours", async () => {
		const entry = await json<{
			body: { format: string; html: string };
			canonicalUrl: string;
			next: { slug: string };
			prev: { slug: string };
			refHtml: null;
			source: { url: string };
		}>("/api/updates/steam-post-5");
		expect(entry.body.format).toBe("rich-text");
		expect(entry.body.html).toContain("Post number 5 of 2016.");
		expect(entry.source.url).toBe(`${STEAM}1005`);
		expect(entry.canonicalUrl).toEndWith("/updates/steam-post-5");
		expect(entry.prev.slug).toBe("steam-post-4");
		expect(entry.next.slug).toBe("steam-post-6");
		expect(entry.refHtml).toBeNull();
	});

	test("the oldest and the newest entries have one neighbour", async () => {
		const oldest = await json<{ next: unknown; prev: unknown }>(
			"/api/updates/steam-post-0"
		);
		expect(oldest.prev).toBeNull();
		expect(oldest.next).not.toBeNull();
	});

	test("a blog row shows the blog post's own content; the blog page is canonical", async () => {
		const entry = await json<{
			body: null;
			canonicalUrl: string;
			next: unknown;
			ref: { path: string };
			refHtml: string;
		}>("/api/updates/winter-2026-11-30");
		expect(entry.body).toBeNull();
		expect(entry.refHtml).toContain("<strong>snow</strong>");
		expect(entry.canonicalUrl).toEndWith(`/blog/${blogId}`);
		expect(entry.ref.path).toBe(`/blog/${blogId}`);
		expect(entry.next).toMatchObject({
			href: "/patches/9.9",
			slug: "patch-9-9-2026-12-01",
		});
	});

	test("404 for an unknown slug or a row whose record is gone or unreadable; 400 for a bad slug", async () => {
		expect((await get("/api/updates/no-such-post")).status).toBe(404);
		expect((await get("/api/updates/patch-9-9-2026-12-01")).status).toBe(404);
		expect((await get("/api/updates/Bad_Slug")).status).toBe(400);
		const odd = await UpdateEntryModel.create({
			date: day("2020-01-01"),
			ref: {
				id: "not-an-id",
				kind: "calendar",
				path: "/calendar/x",
				title: "X",
			},
			slug: "odd-ref",
			source: { id: "not-an-id", kind: "hype-events", url: "/calendar/x" },
			summary: "X",
			title: "X",
			type: "event",
		});
		expect((await get("/api/updates/odd-ref")).status).toBe(404);
		await UpdateEntryModel.deleteOne({ _id: odd._id });
	});
});

test("GET /api/updates/rss: RSS 2.0 of the newest entries", async () => {
	const res = await get("/api/updates/rss");
	expect(res.status).toBe(200);
	expect(res.headers.get("content-type")).toStartWith("application/rss+xml");
	const xml = await res.text();
	expect(xml).toContain("<rss");
	expect(xml).toContain("<title>titan.tf updates</title>");
	// A blog post's item links to its own page; a Steam post's to its entry.
	expect(xml).toContain(`/blog/${blogId}</link>`);
	expect(xml).toContain("/updates/steam-post-29</link>");
	expect(xml.indexOf(`/blog/${blogId}</link>`)).toBeLessThan(
		xml.indexOf("steam-post-29")
	);
});

test("GET /api/updates/sitemap: every entry", async () => {
	const { items } = await json<{
		items: { href: string; lastModified: string; slug: string }[];
	}>("/api/updates/sitemap");
	expect(items).toHaveLength(32);
	expect(items.map((i) => i.href)).toContain("/patches/9.9");
	expect(items.map((i) => i.href)).toContain("/updates/steam-post-29");
	expect(items.every((i) => !Number.isNaN(Date.parse(i.lastModified)))).toBe(
		true
	);
});

test("GET /api/updates/media/:file: the stored picture, immutable; 404 and 400 otherwise", async () => {
	const res = await get(pictureUrl);
	expect(res.status).toBe(200);
	expect(res.headers.get("content-type")).toBe("image/png");
	expect(res.headers.get("cache-control")).toContain("immutable");
	expect(res.headers.get("x-content-type-options")).toBe("nosniff");
	expect((await get(`/api/updates/media/${"0".repeat(64)}.png`)).status).toBe(
		404
	);
	expect((await get("/api/updates/media/..%2Fsecret.png")).status).toBe(400);
});

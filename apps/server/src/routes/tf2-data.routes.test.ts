// /api/tf2-data over HTTP (#1404): the real app and database, a media bucket
// in memory, and tokens signed with a key of the test's own.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { gzipSync } from "node:zlib";

import {
	TF2_DATA_LIMITS,
	TF2_DATA_PATH,
	tf2DataPublishedSchema,
	tf2DataRefusedSchema,
	tf2DataVersionSchema,
	tf2PictureCheckedSchema,
	tf2PictureStoredSchema,
} from "@hype/contracts/tf2-items/data-api";
import { TF2_DATA_FILES } from "@hype/contracts/tf2-items/data-files";
import {
	type FixtureFiles,
	listOf,
	removeFrom,
	tf2DataFixture,
} from "@hype/contracts/tf2-items/testing/data-fixture";

import type { StaffAlert } from "../services/support/discord";
import {
	type Claims,
	createSigner,
	jobClaims,
	type Signer,
} from "../services/tf2/catalog/testing/job-tokens";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";
import { setTestEnv } from "../testing/test-env";

setTestEnv({
	DATABASE_URL: SERVER_TEST_DB_URL,
	JOBS_ENABLED: "false",
	TF2_CATALOG_DIR: "",
});

const db = await import("@hype/db");
const { createApp } = await import("../app");
const { memoryRateLimits } = await import("../lib/rate-limit");
const { setMediaBucket } = await import("../services/media/storage");
const { setTf2DataAlerts } = await import("../services/tf2/catalog/alerts");
const { setJobKeys } = await import("../services/tf2/catalog/job-token");
const { publishedTf2Data } = await import("../services/tf2/catalog/published");
const { TF2_DATA_RATE_LIMITS } = await import("./tf2-data");

const app = createApp();
const BUILD = 11_345_174;
const BUCKET_URL = "https://media.example.test";
const RUN_URL = "https://github.com/titantf/titan/actions/runs/123";
const SCOUT = "items-scout.json";
/** One pixel. */
const WEBP = new Uint8Array(
	Buffer.from(
		"UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA",
		"base64"
	)
);

let github: Signer;
let token = "";
const objects = new Map<string, Uint8Array<ArrayBuffer>>();
const alerts: StaffAlert[] = [];

const useBucket = () =>
	setMediaBucket({
		publicUrl: (key) => `${BUCKET_URL}/${key}`,
		storage: {
			delete: (key) => {
				objects.delete(key);
				return Promise.resolve();
			},
			get: (key) => Promise.resolve(objects.get(key) ?? null),
			put: (key, bytes) => {
				objects.set(key, new Uint8Array(bytes));
				return Promise.resolve();
			},
		},
	});

beforeAll(async () => {
	await resetTestDatabase();
	github = await createSigner("test-key");
	token = await github.sign(jobClaims());
	setJobKeys(() => Promise.resolve({ keys: [github.publicKey] }));
	setTf2DataAlerts((alert) => {
		alerts.push(alert);
	});
});

beforeEach(async () => {
	await Promise.all([
		db.Tf2DataFileModel.deleteMany({}),
		db.Tf2DataStateModel.deleteMany({}),
		db.Tf2DataPictureModel.deleteMany({}),
		db.RateLimitModel.deleteMany({}),
	]);
	memoryRateLimits.clear();
	publishedTf2Data().refresh();
	alerts.length = 0;
	objects.clear();
	useBucket();
});

afterAll(async () => {
	setJobKeys(undefined);
	setTf2DataAlerts(undefined);
	setMediaBucket(undefined);
	await clearTestDatabase();
	publishedTf2Data().refresh();
});

const get = async (path: string, headers: Record<string, string> = {}) =>
	await app.request(`${TF2_DATA_PATH}${path}`, { headers });

async function send(
	method: string,
	path: string,
	body: RequestInit["body"],
	headers: Record<string, string> = {}
): Promise<Response> {
	return await app.request(`${TF2_DATA_PATH}${path}`, {
		body,
		headers: {
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
			...headers,
		},
		method,
	});
}

const zippedJson = (value: unknown) =>
	new Uint8Array(gzipSync(JSON.stringify(value)));

const publish = (
	files: FixtureFiles,
	{ build = BUILD, ...rest }: { build?: number; force?: boolean } = {}
) =>
	send("POST", "/publish", zippedJson({ build, files, ...rest }), {
		"content-encoding": "gzip",
	});

async function published(res: Promise<Response>) {
	const answer = await res;
	const body = await answer.json();
	expect([answer.status, body]).toEqual([200, expect.anything()]);
	return tf2DataPublishedSchema.parse(body);
}

async function refusedFor(res: Promise<Response>): Promise<string> {
	const answer = await res;
	expect(answer.status).toBe(422);
	return tf2DataRefusedSchema.parse(await answer.json()).refused.join("\n");
}

const version = async () =>
	tf2DataVersionSchema.parse(await (await get("/version")).json());

/** The fixture after `change`. */
function changed(change: (files: FixtureFiles) => void): FixtureFiles {
	const files = tf2DataFixture();
	change(files);
	return files;
}

const scoutItems = (files: FixtureFiles) => listOf(files, SCOUT, "items");

describe("reading", () => {
	test("nothing is published at first", async () => {
		expect(await version()).toEqual({
			build: null,
			counts: {},
			publishedAt: null,
		});
		expect((await get(`/files/${SCOUT}`)).status).toBe(404);
	});

	test("a published file is served, and 304 when it is known", async () => {
		const files = tf2DataFixture();
		const { counts } = await published(publish(files));
		expect(Object.keys(counts)).toHaveLength(TF2_DATA_FILES.length);

		const live = await version();
		expect([live.build, live.counts]).toEqual([BUILD, counts]);

		const res = await get(`/files/${SCOUT}`);
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toContain("public");
		expect(await res.json()).toEqual(files[SCOUT]);

		const etag = res.headers.get("etag") ?? "";
		const again = await get(`/files/${SCOUT}`, { "if-none-match": etag });
		expect([etag.length > 0, again.status]).toEqual([true, 304]);
	});

	test("a reader that takes gzip gets gzip", async () => {
		await published(publish(tf2DataFixture()));
		const res = await get("/files/effects.json", {
			"accept-encoding": "br, gzip",
		});
		expect(res.headers.get("content-encoding")).toBe("gzip");
		expect(res.headers.get("vary")?.toLowerCase()).toContain("accept-encoding");
		const plain = await get("/files/effects.json", {
			"accept-encoding": "gzip;q=0",
		});
		expect(plain.headers.get("content-encoding")).toBeNull();
	});

	test("trade-goods.json and unknown names are never served", async () => {
		await published(publish(tf2DataFixture()));
		for (const name of [
			"trade-goods.json",
			"trade-goods%2Ejson",
			"other.json",
			"..%2Ftrade-goods.json",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			expect((await get(`/files/${name}`)).status).toBe(404);
		}
	});
});

describe("publishing", () => {
	test("a broken file is refused and nothing is published", async () => {
		const reasons = await refusedFor(
			publish(
				changed((files) => {
					files["taunts.json"] = { items: "none", v: 1 };
				})
			)
		);
		expect(reasons).toContain("taunts.json: items");
		expect((await version()).build).toBeNull();
		expect(await db.Tf2DataFileModel.countDocuments()).toBe(0);
		expect(alerts).toHaveLength(1);
	});

	test("a shrunken file is refused and the old data is still served", async () => {
		await published(publish(tf2DataFixture()));
		const smaller = changed((files) => {
			removeFrom(scoutItems(files), 60);
			listOf(files, "items-heavy.json", "items")["1"] = {
				i: "new",
				n: "New",
				s: "cosmetic",
			};
		});
		for (const force of [false, true]) {
			const reasons =
				// biome-ignore lint/performance/noAwaitInLoops: one publish at a time
				await refusedFor(publish(smaller, { build: BUILD + 1, force }));
			expect(reasons).toContain(SCOUT);
		}
		expect((await version()).build).toBe(BUILD);
		const heavy = (await (await get("/files/items-heavy.json")).json()) as {
			items: Record<string, { n: string } | undefined>;
		};
		expect(heavy.items["1"]?.n).toBe("Item 1");
		// Told once, not for every run that finds the same.
		expect(alerts).toHaveLength(1);
	});

	test("a few removed ids are still served with their last entry", async () => {
		await published(publish(tf2DataFixture()));
		const { counts } = await published(
			publish(
				changed((files) => {
					removeFrom(scoutItems(files), 5);
				}),
				{ build: BUILD + 1 }
			)
		);
		const scout = (await (await get(`/files/${SCOUT}`)).json()) as {
			items: Record<string, { n: string } | undefined>;
		};
		expect(scout.items["1"]?.n).toBe("Item 1");
		expect(Object.keys(scout.items)).toHaveLength(counts[SCOUT] ?? 0);
	});

	test("the same build changes nothing without force; an older one is refused", async () => {
		await published(publish(tf2DataFixture()));
		const before = await version();
		const same = await published(publish(tf2DataFixture()));
		expect(same.unchanged).toBe(true);
		expect(await version()).toEqual(before);
		expect(
			await refusedFor(publish(tf2DataFixture(), { build: BUILD - 1 }))
		).toContain("older");
		const forced = await published(publish(tf2DataFixture(), { force: true }));
		expect(forced.unchanged).toBeUndefined();
	});

	test("only the last three versions stay stored", async () => {
		for (let build = BUILD; build < BUILD + 5; build += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: publishes follow each other
			await published(publish(tf2DataFixture(), { build }));
		}
		expect(await db.Tf2DataFileModel.countDocuments()).toBe(
			3 * TF2_DATA_FILES.length
		);
	}, 60_000);

	test("a body that is no gzip, no JSON or too large is refused", async () => {
		const zipped = { "content-encoding": "gzip" };
		expect(await refusedFor(send("POST", "/publish", "{}", zipped))).toContain(
			"gzip"
		);
		expect(await refusedFor(send("POST", "/publish", "{"))).toContain("JSON");
		expect(await refusedFor(send("POST", "/publish", "{}"))).toContain("build");
		const other = { "content-encoding": "br" };
		expect((await send("POST", "/publish", "{}", other)).status).toBe(415);

		const bomb = gzipSync(Buffer.alloc(TF2_DATA_LIMITS.jsonBytes + 1));
		expect(
			(await send("POST", "/publish", new Uint8Array(bomb), zipped)).status
		).toBe(413);
		const long = new Uint8Array(TF2_DATA_LIMITS.bodyBytes + 1);
		expect((await send("POST", "/publish", long)).status).toBe(413);
	}, 30_000);
});

describe("who may write", () => {
	const writes: [string, string][] = [
		["POST", "/publish"],
		["POST", "/pictures/check"],
		["PUT", "/pictures/taunts/1.webp"],
		["POST", "/failed"],
	];

	test.each(writes)("%s %s needs the job's token", async (method, path) => {
		const elsewhere: Claims = { ...jobClaims(), repository: "someone/titan" };
		const stranger = await createSigner("test-key");
		const signed = await Promise.all([
			github.sign(elsewhere),
			stranger.sign(jobClaims()),
		]);
		for (const bearer of ["a.b.c", ...signed]) {
			const authorization = `Bearer ${bearer}`;
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await send(method, path, "{}", { authorization });
			expect(res.status).toBe(401);
		}
		expect(objects.size).toBe(0);
	});

	test("guesses run into the rate limit", async () => {
		const { max } = TF2_DATA_RATE_LIMITS.publish;
		const authorization = "Bearer a.b.c";
		for (let i = 0; i < max; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the hits are counted in order
			await send("POST", "/publish", "{}", { authorization });
		}
		const res = await send("POST", "/publish", "{}", { authorization });
		expect(res.status).toBe(429);
	});
});

describe("pictures", () => {
	const webp = { "content-type": "image/webp" };
	const path = "taunts/30000.webp";
	const check = (paths: string[]) =>
		send("POST", "/pictures/check", JSON.stringify({ paths }));

	test("a missing picture is stored once and then known", async () => {
		const before = tf2PictureCheckedSchema.parse(
			await (await check([path])).json()
		);
		expect(before).toEqual({ base: `${BUCKET_URL}/tf2/`, missing: [path] });

		const res = await send("PUT", `/pictures/${path}`, WEBP, webp);
		expect(res.status).toBe(200);
		const { url } = tf2PictureStoredSchema.parse(await res.json());
		expect(url).toBe(`${BUCKET_URL}/tf2/${path}`);
		expect([...objects.keys()]).toEqual([`tf2/${path}`]);

		const after = tf2PictureCheckedSchema.parse(
			await (await check([path, "skins/1.png"])).json()
		);
		expect(after.missing).toEqual(["skins/1.png"]);
	});

	test("the job's zipped list is read, with the deepest icon path", async () => {
		const icon =
			"icons/backpack/workshop/player/items/scout/bonk_mask/bonk_mask.webp";
		const res = await send(
			"POST",
			"/pictures/check",
			zippedJson({ paths: [icon] }),
			{ "content-encoding": "gzip" }
		);
		expect(res.status).toBe(200);
		expect(tf2PictureCheckedSchema.parse(await res.json()).missing).toEqual([
			icon,
		]);
	});

	test.each([
		["..%2Fuploads%2Fa.webp"],
		["a%2F..%2Fb.webp"],
		["a.svg"],
		["a.webp.html"],
		["a b.webp"],
		["1/2/3/4/5/6/7/8/9/10/a.webp"],
	])("the path %s is refused", async (bad) => {
		const res = await send(
			"PUT",
			`/pictures/${bad.replaceAll(" ", "%20")}`,
			WEBP,
			webp
		);
		expect(res.status).toBe(400);
		expect(objects.size).toBe(0);
	});

	test("bytes that are no WebP or PNG, or too many, are refused", async () => {
		const html = new TextEncoder().encode("<script>alert(1)</script>");
		const asPng = { "content-type": "image/png" };
		const large = new Uint8Array(TF2_DATA_LIMITS.pictureBytes + 1);
		large.set(WEBP);
		const put = async (
			target: string,
			bytes: Uint8Array<ArrayBuffer>,
			headers: Record<string, string>
		) => (await send("PUT", `/pictures/${target}`, bytes, headers)).status;
		expect(await put("a.webp", html, webp)).toBe(415);
		expect(await put("a.png", WEBP, asPng)).toBe(415);
		expect(await put("a.webp", WEBP, asPng)).toBe(415);
		expect(await put("a.webp", large, webp)).toBe(413);
		expect(objects.size).toBe(0);
	});

	test("without a bucket the answer is 503", async () => {
		setMediaBucket(null);
		expect((await check([path])).status).toBe(503);
		expect((await send("PUT", `/pictures/${path}`, WEBP, webp)).status).toBe(
			503
		);
	});
});

describe("a failed run", () => {
	const failed = (body: Record<string, unknown>) =>
		send("POST", "/failed", JSON.stringify(body));

	test("staff are told once for the same step", async () => {
		const body = { message: "No room", runUrl: RUN_URL, step: "download" };
		expect((await failed(body)).status).toBe(200);
		expect((await failed(body)).status).toBe(200);
		expect(alerts).toHaveLength(1);
		expect(alerts[0]?.description).toContain(RUN_URL);
		await failed({ ...body, step: "convert" });
		expect(alerts).toHaveLength(2);
	});

	test("a zipped report is read, broken gzip is refused", async () => {
		const zipped = { "content-encoding": "gzip" };
		const body = { message: "No room", runUrl: RUN_URL, step: "build" };
		const res = await send("POST", "/failed", zippedJson(body), zipped);
		expect([res.status, alerts.length]).toEqual([200, 1]);
		expect((await send("POST", "/failed", "{}", zipped)).status).toBe(400);
	});

	test("a link to anywhere else is refused", async () => {
		const res = await failed({
			message: "",
			runUrl: "https://example.com/titantf/titan/actions/runs/1",
			step: "download",
		});
		expect(res.status).toBe(400);
		expect(alerts).toHaveLength(0);
	});
});

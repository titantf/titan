// HTTP checks of /api/page-background: upload, read back, replace, clear,
// the served picture's headers, revalidation, where it is stored and under
// which name, and that one account never sees or touches another's.
import { describe, expect, spyOn, test } from "bun:test";

import {
	PAGE_BACKGROUND_LIMITS as LIMITS,
	PAGE_BACKGROUND_PATH,
	PAGE_BACKGROUND_TYPE,
} from "@hype/contracts/page-background";
import { pageBackgroundRemovedSchema } from "@hype/contracts/page-background-schemas";
import { Image } from "bun";

import { webpChunks } from "../services/page-background/sniff";
import { PAGE_BACKGROUND_BUCKET } from "../services/page-background/store";
import {
	app,
	call,
	db,
	makeUser,
	registerPageBackgroundSuite,
	saved,
	stored,
	upload,
} from "../services/page-background/testing/kit";
import {
	asText,
	jpegWithExif,
	PLANTED,
	png,
	webp,
} from "../services/page-background/testing/pictures";

registerPageBackgroundSuite();

/** A strong ETag: 43 base64url characters in quotes. */
const ETAG_RE = /^"[\w-]{43}"$/;
/** A stored picture named after an ObjectId. */
const STORED_NAME_RE = /^page-background\/[a-f0-9]{24}\.webp$/;

const chunkTypes = (bytes: Uint8Array): string[] =>
	[...webpChunks(bytes)].map((chunk) => chunk.type);

/** The stored GridFS files of the page background bucket. */
const storedFiles = () =>
	db.mongoose.connection
		.collection(`${PAGE_BACKGROUND_BUCKET}.files`)
		.find({}, { projection: { _id: 0, filename: 1 } })
		.toArray();

describe("PUT then GET", () => {
	test("a PNG comes back as a WebP of the same size, headers set", async () => {
		const user = await makeUser();
		expect(await saved(user, png(320, 180, { metadata: true }))).toEqual({
			bytes: expect.any(Number),
			height: 180,
			width: 320,
		});
		const res = await call("GET", user);
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toBe(PAGE_BACKGROUND_TYPE);
		expect(res.headers.get("x-content-type-options")).toBe("nosniff");
		expect(res.headers.get("cache-control")).toBe("private, no-cache");
		expect(res.headers.get("content-disposition")).toBe(
			'inline; filename="background.webp"'
		);
		expect(res.headers.get("etag")).toMatch(ETAG_RE);
		const bytes = new Uint8Array(await res.arrayBuffer());
		expect(asText(bytes.subarray(0, 4))).toBe("RIFF");
		expect(chunkTypes(bytes)).toEqual(["VP8 "]);
		expect(asText(bytes)).not.toContain(PLANTED);
		const meta = await new Image(bytes).metadata();
		expect([meta.format, meta.width, meta.height]).toEqual(["webp", 320, 180]);
	});

	test("the answer's byte count is what GET serves", async () => {
		const user = await makeUser();
		const body = await saved(user, await jpegWithExif(200, 100));
		const bytes = await stored(user);
		expect(bytes?.length).toBe(body.bytes);
		expect(asText(bytes ?? new Uint8Array())).not.toContain(PLANTED);
	});

	test("a big picture is scaled to the output edge", async () => {
		const user = await makeUser();
		const body = await saved(user, png(LIMITS.inputEdge, 64));
		expect(body.width).toBe(LIMITS.outputEdge);
		expect(body.height).toBe(
			Math.round((64 * LIMITS.outputEdge) / LIMITS.inputEdge)
		);
	});

	test("a second upload replaces the first", async () => {
		const user = await makeUser();
		await saved(user, png(100, 50));
		const first = await stored(user);
		expect(await saved(user, await webp(60, 90))).toEqual({
			bytes: expect.any(Number),
			height: 90,
			width: 60,
		});
		const second = await stored(user);
		expect(second).not.toEqual(first);
		const meta = await new Image(second ?? new Uint8Array()).metadata();
		expect([meta.width, meta.height]).toEqual([60, 90]);
	});

	test("an upload that fails halfway leaves the picture that was there", async () => {
		const user = await makeUser();
		await saved(user, png(100, 50));
		const first = await stored(user);
		const bucket = db.mongoose.mongo.GridFSBucket.prototype;
		const open = bucket.openUploadStream;
		const cut = spyOn(bucket, "openUploadStream").mockImplementation(function (
			this: typeof bucket,
			...args: Parameters<typeof open>
		) {
			const stream = open.apply(this, args);
			stream._final = (done) => done(new Error("the database went away"));
			return stream;
		});
		try {
			expect((await upload(user, png(60, 90))).status).toBe(500);
			expect(cut).toHaveBeenCalledTimes(1);
		} finally {
			cut.mockRestore();
		}
		expect(first).not.toBeNull();
		expect(await stored(user)).toEqual(first);
		// The next one is stored, and is the only file again.
		await saved(user, png(60, 90));
		expect(await stored(user)).not.toEqual(first);
		const names = (await storedFiles()).map((file) => file.filename);
		expect(names.filter((name) => name.includes(user.id))).toHaveLength(1);
	});

	test("If-None-Match of the current picture is 304, an old one is 200", async () => {
		const user = await makeUser();
		await saved(user, png(80, 40));
		const etag = (await call("GET", user)).headers.get("etag") ?? "";
		const hit = await call("GET", user, { headers: { "if-none-match": etag } });
		expect(hit.status).toBe(304);
		expect(await hit.text()).toBe("");
		await saved(user, png(40, 80));
		const miss = await call("GET", user, {
			headers: { "if-none-match": etag },
		});
		expect(miss.status).toBe(200);
		expect(miss.headers.get("etag")).not.toBe(etag);
	});
});

describe("storage", () => {
	test("the stored name comes from the account id, never the file name", async () => {
		const user = await makeUser();
		await saved(user, png(32, 32));
		const res = await upload(user, png(48, 48), {
			name: "../../etc/passwd.svg",
			type: "image/svg+xml",
		});
		expect(res.status).toBe(200);
		const names = (await storedFiles()).map((file) => file.filename);
		expect(names).toContain(`page-background/${user.id}.webp`);
		expect(names.filter((name) => name.includes(user.id))).toEqual([
			`page-background/${user.id}.webp`,
		]);
		for (const name of names) {
			expect(name).toMatch(STORED_NAME_RE);
		}
	});
});

describe("GET without a picture", () => {
	test("is 204 with no body and not cached as shared", async () => {
		const user = await makeUser();
		const res = await call("GET", user);
		expect(res.status).toBe(204);
		expect(await res.text()).toBe("");
		expect(res.headers.get("cache-control")).toBe("private, no-cache");
	});
});

describe("DELETE", () => {
	test("clears the picture, then answers that there was none", async () => {
		const user = await makeUser();
		await saved(user, png(64, 64));
		const first = await call("DELETE", user);
		expect(first.status).toBe(200);
		expect(pageBackgroundRemovedSchema.parse(await first.json())).toEqual({
			removed: true,
		});
		expect(await stored(user)).toBeNull();
		const again = await call("DELETE", user);
		expect(await again.json()).toEqual({ removed: false });
	});
});

describe("one account per picture", () => {
	test("another account neither sees, replaces nor clears it", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		await saved(owner, png(120, 60));
		const mine = await stored(owner);
		expect(await stored(other)).toBeNull();
		await saved(other, png(30, 30));
		expect(await stored(owner)).toEqual(mine);
		expect(await (await call("DELETE", other)).json()).toEqual({
			removed: true,
		});
		expect(await stored(owner)).toEqual(mine);
	});

	test("a query or id in the URL is refused, not followed", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		await saved(owner, png(20, 20));
		const headers = { cookie: other.cookie };
		const byQuery = await app.request(
			`${PAGE_BACKGROUND_PATH}?user=${owner.id}`,
			{ headers }
		);
		expect(byQuery.status).toBe(400);
		const byPath = await app.request(`${PAGE_BACKGROUND_PATH}/${owner.id}`, {
			headers,
		});
		expect(byPath.status).toBe(404);
		expect(await stored(other)).toBeNull();
	});
});

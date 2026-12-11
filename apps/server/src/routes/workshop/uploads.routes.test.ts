// HTTP tests of the Item Designer's sounds: the upload route (roles, rate
// limit, what it accepts, retries), attaching a sound to a submission (only
// your own, only once) and who may listen. The sweep and staff removal are
// in ./uploads-removal.routes.test.ts.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import {
	AUDIO_UPLOAD_MAX_BYTES,
	AUDIO_UPLOADS_PER_HOUR,
	UNATTACHED_UPLOAD_CAP,
} from "@hype/contracts/workshop-designer";

import {
	uploadKey,
	uploadStorage,
} from "../../services/workshop/upload-storage";
import { clearTestDatabase } from "../../testing/db";
import {
	call,
	db,
	designed,
	listen,
	makeUser,
	submitSound,
	tone,
	upload,
	uploadRaw,
} from "../../testing/workshop-designer";

const SHA256_HEX_RE = /^[0-9a-f]{64}$/u;

const {
	mongoose,
	WorkshopDesignModel,
	WorkshopSubmissionModel,
	WorkshopUploadModel,
} = db;

beforeAll(async () => {
	await mongoose.connection.asPromise();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("POST /uploads/audio", () => {
	test("stores the designer's WAV and returns what its header says", async () => {
		const user = await makeUser();
		const bytes = tone(2);
		const res = await upload(user, bytes);
		expect(res.status).toBe(201);
		expect(res.body).toMatchObject({
			bytes: bytes.length,
			durationMs: 2000,
			kind: "battle-call",
			sampleRate: 44_100,
		});
		expect(res.body.sha256).toMatch(SHA256_HEX_RE);
		const record = await WorkshopUploadModel.findById(res.body.id).lean();
		expect(record).toMatchObject({ submissionId: null });
		expect(String(record?.ownerId)).toBe(user.id);
		expect(record?.storedAt).toBeInstanceOf(Date);
		const stored = await uploadStorage().get(uploadKey(res.body.id));
		expect(stored?.length).toBe(bytes.length);
	});

	test("signed out, missing key, wrong form", async () => {
		const user = await makeUser();
		expect((await upload(null, tone(1))).status).toBe(401);
		const noKey = await upload(user, tone(1), "battle-call", null);
		expect(noKey.status).toBe(400);
		expect(noKey.code).toBe("IDEMPOTENCY_KEY_REQUIRED");
		// A JSON body is not an upload.
		const json = await call("POST", "/uploads/audio", user, { kind: "rem" });
		expect(json.status).toBe(400);
		expect(json.code).toBe("VALIDATION_ERROR");
		expect((await upload(user, tone(1), "trail")).code).toBe(
			"VALIDATION_ERROR"
		);
	});

	test("rejects everything that is not the designer's WAV, with a code", async () => {
		const user = await makeUser();
		const notWav = new Uint8Array(2048);
		notWav.set([0xff, 0xfb, 0x90, 0x00]);
		const refused: [Uint8Array<ArrayBuffer>, string, string, number][] = [
			[notWav, "battle-call", "NOT_WAV", 422],
			[tone(1, 440, 48_000), "battle-call", "WAV_SAMPLE_RATE", 422],
			[tone(6), "battle-call", "WAV_TOO_LONG", 422],
			[tone(1), "name-tag", "NOT_A_SOUND_KIND", 422],
			[tone(0.1), "medic-cry", "WAV_TOO_SHORT", 422],
		];
		for (const [bytes, kind, code, status] of refused) {
			// biome-ignore lint/performance/noAwaitInLoops: one user, well under its rate limit
			const res = await upload(user, bytes, kind);
			expect([code, res.status]).toEqual([res.code, status]);
		}
		expect(await WorkshopUploadModel.countDocuments({ ownerId: user.id })).toBe(
			0
		);
	});

	test("too large: the WAV cap, then the route's own body limit", async () => {
		const user = await makeUser();
		// Just over the 1.5 MiB WAV cap, still inside the body limit.
		const over = new Uint8Array(AUDIO_UPLOAD_MAX_BYTES + 1024);
		const capped = await upload(user, over, "rem");
		expect([capped.status, capped.code]).toEqual([413, "AUDIO_TOO_LARGE"]);
		// Over the body limit of this route.
		const huge = await upload(user, new Uint8Array(1800 * 1024), "rem");
		expect([huge.status, huge.code]).toEqual([413, "PAYLOAD_TOO_LARGE"]);
		expect(await WorkshopUploadModel.countDocuments({ ownerId: user.id })).toBe(
			0
		);
	});

	test("the same file again returns the first upload; a replay runs nothing", async () => {
		const user = await makeUser();
		const bytes = tone(1, 523);
		const first = await upload(user, bytes);
		const again = await upload(user, bytes);
		expect(again.status).toBe(200);
		expect(again.body.id).toBe(first.body.id);

		// Byte-identical retry with the same key: the stored response.
		const key = randomUUID();
		const other = tone(1, 660);
		const a = await uploadRaw(user, other, "battle-call", key);
		const b = await uploadRaw(user, other, "battle-call", key);
		expect(a.status).toBe(201);
		expect(b.status).toBe(201);
		expect(b.headers.get("idempotent-replayed")).toBe("true");
		expect(await b.json()).toEqual(await a.json());
		expect(await WorkshopUploadModel.countDocuments({ ownerId: user.id })).toBe(
			2
		);
	});

	test("a player holds at most 5 unattached uploads: the oldest goes", async () => {
		const user = await makeUser();
		const ids: string[] = [];
		for (let i = 0; i <= UNATTACHED_UPLOAD_CAP; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: upload order is what the cap acts on
			const res = await upload(user, tone(1, 300 + i * 20));
			expect(res.status).toBe(201);
			ids.push(res.body.id);
		}
		const left = await WorkshopUploadModel.find({ ownerId: user.id }).lean();
		expect(left).toHaveLength(UNATTACHED_UPLOAD_CAP);
		expect(left.map((u) => String(u._id))).not.toContain(ids[0]);
		expect(await uploadStorage().get(uploadKey(ids[0] ?? ""))).toBeNull();
	});

	test("rate limit: 10 uploads per hour per player", async () => {
		const user = await makeUser();
		const notWav = new Uint8Array(64);
		for (let i = 0; i < AUDIO_UPLOADS_PER_HOUR; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: counting requests in order
			expect((await upload(user, notWav)).status).toBe(422);
		}
		const limited = await upload(user, tone(1));
		expect([limited.status, limited.code]).toEqual([429, "RATE_LIMITED"]);
		expect(limited.res.headers.get("retry-after")).toBeTruthy();
	});
});

describe("attaching a sound to a submission", () => {
	test("the submission carries the sound and the function staff copy", async () => {
		const author = await makeUser();
		const { submissionId, uploadId } = await submitSound(author);
		const detail = await call<{
			design: { audio: Record<string, unknown>; soundName: string };
			submission: { itemFunction: string; itemType: string };
		}>("GET", `/submissions/${submissionId}?view=0`, author);
		const suffix = uploadId.slice(-6);
		expect(detail.body.submission).toMatchObject({
			itemFunction: `ws_victory_fanfare_${suffix}`,
			itemType: "Battle Call",
		});
		expect(detail.body.design.soundName).toBe(`ws_victory_fanfare_${suffix}`);
		expect(detail.body.design.audio).toMatchObject({
			canDownload: true,
			canListen: true,
			canRemove: false,
			durationMs: 1000,
			id: uploadId,
			removed: false,
			sampleRate: 44_100,
		});
		const record = await WorkshopUploadModel.findById(uploadId).lean();
		expect(String(record?.submissionId)).toBe(submissionId);
	});

	test("a Dispenser Theme's function ends with its loop seconds", async () => {
		const author = await makeUser();
		const up = await upload(author, tone(2.5), "dispenser-theme");
		const created = await call<{ id: string }>(
			"POST",
			"/submissions",
			author,
			designed(
				{ kind: "dispenser-theme", uploadId: up.body.id },
				{ itemName: "Lo-fi Loop" }
			)
		);
		const doc = await WorkshopSubmissionModel.findById(created.body.id).lean();
		expect(doc?.itemFunction).toBe(
			`ws_lo_fi_loop_${up.body.id.slice(-6)},2.50`
		);
	});

	test("only your own upload, only once, only for its kind", async () => {
		const author = await makeUser();
		const thief = await makeUser();
		const up = await upload(author, tone(1, 700));
		const body = designed({ kind: "battle-call", uploadId: up.body.id });

		const stolen = await call("POST", "/submissions", thief, body);
		expect([stolen.status, stolen.code]).toEqual([422, "UPLOAD_NOT_AVAILABLE"]);
		const wrongKind = await call(
			"POST",
			"/submissions",
			author,
			designed({ kind: "death-cry", uploadId: up.body.id })
		);
		expect(wrongKind.code).toBe("UPLOAD_NOT_AVAILABLE");
		const missing = await call(
			"POST",
			"/submissions",
			author,
			designed({ kind: "battle-call" })
		);
		expect([missing.status, missing.code]).toEqual([422, "UPLOAD_REQUIRED"]);
		expect(
			await WorkshopSubmissionModel.countDocuments({
				userId: { $in: [author.id, thief.id] },
			})
		).toBe(0);

		// Two submissions race for one upload: one wins, nothing is half made.
		const race = await Promise.all([
			call("POST", "/submissions", author, body),
			call("POST", "/submissions", author, body),
		]);
		expect(race.map((r) => r.status).sort()).toEqual([201, 422]);
		expect(
			await WorkshopSubmissionModel.countDocuments({ userId: author.id })
		).toBe(1);
		expect(
			await WorkshopDesignModel.countDocuments({ uploadId: up.body.id })
		).toBe(1);
		const later = await call("POST", "/submissions", author, body);
		expect(later.code).toBe("UPLOAD_NOT_AVAILABLE");
	});
});

describe("GET /uploads/:id/audio", () => {
	test("who may listen, before and after the sound is attached", async () => {
		const author = await makeUser();
		const other = await makeUser();
		const mod = await makeUser("mod");
		const up = await upload(author, tone(1, 800));
		const { id } = up.body;
		const statuses = async () =>
			Promise.all(
				[author, mod, other, null].map(
					async (u) => (await listen(u, id)).status
				)
			);
		// Unattached: the uploader and staff only.
		expect(await statuses()).toEqual([200, 200, 404, 401]);

		const created = await call<{ id: string }>(
			"POST",
			"/submissions",
			author,
			designed({ kind: "battle-call", uploadId: id })
		);
		// On an open submission: every signed-in player; never signed out.
		expect(await statuses()).toEqual([200, 200, 200, 401]);
		const seen = await call<{ design: { audio: Record<string, unknown> } }>(
			"GET",
			`/submissions/${created.body.id}?view=0`,
			other
		);
		expect(seen.body.design.audio).toMatchObject({
			canDownload: false,
			canListen: true,
			canRemove: false,
		});
		const anon = await call<{ design: { audio: { canListen: boolean } } }>(
			"GET",
			`/submissions/${created.body.id}?view=0`,
			null
		);
		expect(anon.body.design.audio.canListen).toBe(false);

		// Closed by its author: other players lose access.
		const closed = await call(
			"POST",
			`/submissions/${created.body.id}/close`,
			author,
			{ reason: "changed my mind" }
		);
		expect(closed.status).toBe(200);
		expect(await statuses()).toEqual([200, 200, 404, 401]);
	});

	test("a deleted submission's sound is for staff and its author only", async () => {
		const author = await makeUser();
		const other = await makeUser();
		const mod = await makeUser("mod");
		const { submissionId, uploadId } = await submitSound(author, "medic-cry");
		expect((await listen(other, uploadId)).status).toBe(200);
		const removed = await call("DELETE", `/submissions/${submissionId}`, mod, {
			reason: "spam",
		});
		expect(removed.status).toBe(200);
		expect((await listen(other, uploadId)).status).toBe(404);
		expect((await listen(mod, uploadId)).status).toBe(200);
		expect((await listen(author, uploadId)).status).toBe(200);
	});

	test("headers, download and ranges", async () => {
		const author = await makeUser();
		const other = await makeUser();
		const { uploadId } = await submitSound(author, "battle-call", 1, 880);
		const res = await listen(other, uploadId);
		expect(res.headers.get("content-type")).toBe("audio/wav");
		expect(res.headers.get("x-content-type-options")).toBe("nosniff");
		expect(res.headers.get("cache-control")).toBe(
			"private, max-age=0, must-revalidate"
		);
		expect(res.headers.get("content-disposition")).toBe(
			`inline; filename="ws_victory_fanfare_${uploadId.slice(-6)}.wav"`
		);
		const body = new Uint8Array(await res.arrayBuffer());
		expect(body.length).toBe(tone(1, 880).length);
		expect(String.fromCharCode(...body.subarray(0, 4))).toBe("RIFF");

		// Saving the file is for the author and staff.
		expect((await listen(other, uploadId, "?download=1")).status).toBe(403);
		const saved = await listen(author, uploadId, "?download=1");
		expect(saved.status).toBe(200);
		expect(saved.headers.get("content-disposition")).toStartWith("attachment;");

		const part = await listen(other, uploadId, "", { range: "bytes=0-43" });
		expect(part.status).toBe(206);
		expect(part.headers.get("content-range")).toBe(`bytes 0-43/${body.length}`);
		expect((await part.arrayBuffer()).byteLength).toBe(44);
		const beyond = await listen(other, uploadId, "", {
			range: `bytes=${body.length}-`,
		});
		expect(beyond.status).toBe(416);

		// Unchanged since the last fetch: 304, after the access check.
		const etag = res.headers.get("etag") ?? "";
		const fresh = await listen(other, uploadId, "", { "if-none-match": etag });
		expect(fresh.status).toBe(304);
		expect((await listen(other, "not-an-id")).status).toBe(400);
		expect(
			(await listen(other, String(new mongoose.Types.ObjectId()))).status
		).toBe(404);
	});
});

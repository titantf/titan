// A photo wall accept whose server stopped half way: the post waits for staff
// again and nothing undecided stays public (job `gallery-video-sweep`).
import { describe, expect, spyOn, test } from "bun:test";

import {
	accept,
	call,
	db,
	failures,
	inbox,
	makeUser,
	media,
	pending,
	registerSubmissionSuite,
	reject,
	submitted,
} from "../services/gallery/testing/kit";

const { galleryVideoKey } = await import("../services/gallery/images");
const { reopenStoppedAccepts } = await import(
	"../services/gallery/submissions-take-back"
);

const { pendingKey } = await import("../services/gallery/submissions-storage");
const { pendingVideoKey, videoStore } = await import(
	"../services/gallery/videos-storage"
);

registerSubmissionSuite();

const MINUTE_MS = 60_000;
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE_MS);
/** When a hold taken now is stale. */
const soon = () => ago(-11);

const rowOf = async (id: string) => {
	const row = await db.GallerySubmissionModel.findById(id).lean();
	if (!row) {
		throw new Error("no such submission");
	}
	return row;
};

/** A picture on the public wall under `key`, added `minutes` ago. */
async function onTheWall(
	key: string,
	minutes: number,
	source: "archive" | "submission" = "submission"
): Promise<string> {
	const { ObjectId } = db.mongoose.Types;
	const _id = new ObjectId(
		ObjectId.generate(Math.floor(ago(minutes).getTime() / 1000))
	);
	await db.GalleryImageModel.create({
		_id,
		height: 720,
		key,
		name: "stopped.webp",
		set: "weare",
		source,
		takenAt: ago(minutes),
		width: 1280,
	});
	return String(_id);
}

/** The server stopped `minutes` ago, while it accepted this post. */
const stopAccept = (id: string, minutes: number, more: object = {}) =>
	db.GallerySubmissionModel.updateOne(
		{ _id: id },
		{ $set: { claimedAt: ago(minutes), status: "accepting", ...more } }
	);

const shown = async (key: string): Promise<boolean> => {
	const res = await call("GET", "/api/gallery/weare?limit=60");
	const { images } = (await res.json()) as { images: { id: string }[] };
	return images.some((image) => image.id === key);
};

describe("an accept whose server stopped", () => {
	test("goes back to the queue, its picture off the wall; staff may turn it down", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const { id } = await submitted(owner);
		const { galleryKey } = await rowOf(id);
		await stopAccept(id, 30);
		await onTheWall(galleryKey, 29);
		expect(await shown(galleryKey)).toBe(true);
		// Until then nobody can decide it.
		expect((await reject(mod, id)).status).toBe(409);

		expect(await reopenStoppedAccepts()).toEqual({ failed: 0, reopened: 1 });
		expect(await shown(galleryKey)).toBe(false);
		expect((await rowOf(id)).status).toBe("pending");
		expect(await reopenStoppedAccepts()).toEqual({ failed: 0, reopened: 0 });
		expect((await reject(mod, id)).status).toBe(200);
		expect(await inbox(owner)).toHaveLength(1);
	});

	test("can be accepted again: one picture, one notification", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const { id } = await submitted(owner);
		const { galleryKey } = await rowOf(id);
		await stopAccept(id, 30);
		await onTheWall(galleryKey, 29);
		await reopenStoppedAccepts();
		expect((await accept(mod, id)).status).toBe(200);
		expect(await shown(galleryKey)).toBe(true);
		expect(await db.GalleryImageModel.countDocuments({ key: galleryKey })).toBe(
			1
		);
		expect(await inbox(owner)).toHaveLength(1);
	});

	test("one that still runs is left alone", async () => {
		const { id } = await submitted(await makeUser());
		const { galleryKey } = await rowOf(id);
		await stopAccept(id, 2);
		await onTheWall(galleryKey, 1);
		expect(await reopenStoppedAccepts()).toEqual({ failed: 0, reopened: 0 });
		expect((await rowOf(id)).status).toBe("accepting");
		expect(await shown(galleryKey)).toBe(true);
		await stopAccept(id, 30);
		await reopenStoppedAccepts();
	});

	test("a picture that was there before, or that another accept used, stays", async () => {
		const [older, first, second] = await Promise.all([
			submitted(await makeUser()),
			submitted(await makeUser()),
			submitted(await makeUser()),
		]);
		const olderKey = (await rowOf(older.id)).galleryKey;
		await onTheWall(olderKey, 60);
		await stopAccept(older.id, 30);

		// Two players sent the same picture; the other one was accepted.
		const { galleryKey } = await rowOf(first.id);
		await stopAccept(first.id, 30);
		const galleryImageId = await onTheWall(galleryKey, 29);
		await db.GallerySubmissionModel.updateOne(
			{ _id: second.id },
			{ $set: { galleryImageId, galleryKey, status: "accepted" } }
		);

		expect(await reopenStoppedAccepts()).toEqual({ failed: 0, reopened: 2 });
		expect(await shown(olderKey)).toBe(true);
		expect(await shown(galleryKey)).toBe(true);
	});

	test("the public copy of a video goes too", async () => {
		const { id } = await submitted(await makeUser());
		const { galleryKey } = await rowOf(id);
		await stopAccept(id, 30, { video: { bytes: 2000, seconds: 8 } });
		await onTheWall(galleryKey, 29);
		media.set(galleryVideoKey(galleryKey), new Uint8Array([1]));
		expect(await reopenStoppedAccepts()).toEqual({ failed: 0, reopened: 1 });
		expect(media.has(galleryVideoKey(galleryKey))).toBe(false);
	});

	test("a video the bucket did not remove keeps its post held until it is gone", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const { id } = await submitted(owner);
		const { galleryKey } = await rowOf(id);
		await stopAccept(id, 30, { video: { bytes: 2000, seconds: 8 } });
		await onTheWall(galleryKey, 29);
		media.set(galleryVideoKey(galleryKey), new Uint8Array([1]));

		failures.media = true;
		expect(await reopenStoppedAccepts()).toEqual({ failed: 1, reopened: 0 });
		failures.media = false;
		expect(media.has(galleryVideoKey(galleryKey))).toBe(true);
		expect(await shown(galleryKey)).toBe(false);
		expect((await reject(mod, id)).status).toBe(409);

		expect(await reopenStoppedAccepts(soon())).toEqual({
			failed: 0,
			reopened: 1,
		});
		expect(media.has(galleryVideoKey(galleryKey))).toBe(false);
		expect((await rowOf(id)).status).toBe("pending");
	});
});

describe("an accept that failed after it published the video", () => {
	test("stays held until the public copy is gone", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const { id } = await submitted(owner);
		const { galleryKey } = await rowOf(id);
		await db.GallerySubmissionModel.updateOne(
			{ _id: id },
			{ $set: { video: { bytes: 1, seconds: 8 } } }
		);
		pending.set(pendingVideoKey(id), new Uint8Array([1]));
		// Not a picture: the accept fails right after the video was published.
		pending.set(pendingKey(id), new Uint8Array([1]));
		const videos = videoStore();
		if (!videos) {
			throw new Error("the videos are off");
		}
		const remove = spyOn(videos, "removePublic").mockImplementation(() =>
			Promise.reject(new Error("bucket unavailable"))
		);
		expect((await accept(mod, id)).ok).toBe(false);
		remove.mockRestore();
		expect(media.has(galleryVideoKey(galleryKey))).toBe(true);
		expect((await rowOf(id)).status).toBe("accepting");

		expect(await reopenStoppedAccepts(soon())).toEqual({
			failed: 0,
			reopened: 1,
		});
		expect(media.has(galleryVideoKey(galleryKey))).toBe(false);
		expect((await rowOf(id)).status).toBe("pending");
	});
});

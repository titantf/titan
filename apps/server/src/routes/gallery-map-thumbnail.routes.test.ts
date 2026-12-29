// HTTP tests of the thumbnail staff choose among a map's screenshots (#426):
// who may, what the map's page then shows first, one per map, and the usual
// picture back afterwards. Every change is one line in the staff log.
import { beforeAll, describe, expect, test } from "bun:test";

import type { GalleryPage } from "@hype/contracts/gallery";
import { GALLERY_SUBMISSION_ERROR_CODES as CODES } from "@hype/contracts/gallery-submissions";
import {
	galleryDecisionSchema,
	galleryThumbnailResultSchema,
} from "@hype/contracts/gallery-submissions-schemas";
import type { MapDetail } from "@hype/contracts/maps";

import {
	accept,
	call,
	db,
	expectError,
	makeUser,
	PUBLIC_URL,
	registerSubmissionSuite,
	type SessionUser,
	staffLog,
	submitted,
} from "../services/gallery/testing/kit";

const { hideGalleryImage } = await import("../services/gallery/images");

const MAP = "koth_covermap_a1";
let mod: SessionUser;

registerSubmissionSuite();

beforeAll(async () => {
	await db.MapEntryModel.create({ name: MAP });
	mod = await makeUser("mod");
});

/** A new accepted screenshot of the map; its key. */
async function accepted(): Promise<string> {
	const sent = await submitted(await makeUser(), { map: MAP, place: "map" });
	const { submission } = galleryDecisionSchema.parse(
		await (await accept(mod, sent.id)).json()
	);
	return submission.galleryKey as string;
}

const thumbnail = (
	method: "DELETE" | "PUT",
	key: string,
	user: SessionUser | null = mod
) => call(method, `/admin/map-pictures/${key}/thumbnail`, user);

const urlOf = (key: string) => `${PUBLIC_URL}/gallery/maps/1600/${key}.webp`;

/** The pictures of the map's page, its cover first. */
const shots = async () => {
	const res = await call("GET", `/api/maps/${MAP}`);
	expect(res.status).toBe(200);
	return ((await res.json()) as MapDetail).shots.map((shot) => shot.url);
};

/** The keys the map's gallery marks as its thumbnail. */
const marked = async () => {
	const res = await call("GET", `/api/gallery/maps?map=${MAP}&order=added`);
	const { images } = (await res.json()) as GalleryPage;
	return images.filter((image) => image.thumbnail).map((image) => image.id);
};

describe("the map's thumbnail", () => {
	test("players and signed-out visitors cannot choose it", async () => {
		const key = await accepted();
		const player = await makeUser();
		await Promise.all(
			(["PUT", "DELETE"] as const).map(async (method) => {
				await expectError(
					await thumbnail(method, key, player),
					403,
					"FORBIDDEN"
				);
				await expectError(
					await thumbnail(method, key, null),
					401,
					"UNAUTHORIZED"
				);
			})
		);
		expect(await marked()).toEqual([]);
	});

	test("one per map; taking it back brings the usual picture back", async () => {
		const usual = await shots();
		const [first, second] = [await accepted(), await accepted()];
		const res = await thumbnail("PUT", first);
		expect(res.status).toBe(200);
		expect(galleryThumbnailResultSchema.parse(await res.json())).toEqual({
			id: first,
			map: MAP,
			thumbnail: true,
		});
		// Choosing it again changes and logs nothing more.
		expect((await thumbnail("PUT", first)).status).toBe(200);
		expect((await shots())[0]).toBe(urlOf(first));
		expect(await marked()).toEqual([first]);
		expect(await staffLog(`screenshot ${first} the thumbnail of ${MAP}`)).toBe(
			1
		);

		expect((await thumbnail("PUT", second)).status).toBe(200);
		const now = await shots();
		expect(now[0]).toBe(urlOf(second));
		expect(now).not.toContain(urlOf(first));
		expect(await marked()).toEqual([second]);

		// Nor does taking it back twice.
		for (const _ of [1, 2]) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			expect((await thumbnail("DELETE", second)).status).toBe(200);
		}
		expect(await shots()).toEqual(usual);
		expect(await marked()).toEqual([]);
		expect(
			await staffLog(`screenshot ${second} off as the thumbnail of ${MAP}`)
		).toBe(1);
	});

	test("a picture taken out of the gallery is no thumbnail either", async () => {
		const usual = await shots();
		const key = await accepted();
		expect((await thumbnail("PUT", key)).status).toBe(200);
		const row = await db.GalleryImageModel.findOne({ key, set: "maps" }).lean();
		expect(await hideGalleryImage(String(row?._id), mod.id)).toBe(true);
		expect(await shots()).toEqual(usual);
		await expectError(await thumbnail("PUT", key), 404, CODES.pictureNotFound);
	});

	test("a take-down that stopped half way is finished by the next click", async () => {
		const usual = await shots();
		const key = await accepted();
		expect((await thumbnail("PUT", key)).status).toBe(200);
		// Hidden, but the server stopped before the thumbnail went.
		const row = await db.GalleryImageModel.findOneAndUpdate(
			{ key, set: "maps" },
			{ $set: { hidden: true } }
		).lean();
		expect((await shots())[0]).toBe(urlOf(key));
		expect(await hideGalleryImage(String(row?._id), mod.id)).toBe(false);
		expect(await shots()).toEqual(usual);
	});

	test("only a picture of a map's gallery", async () => {
		await expectError(
			await thumbnail("PUT", "0a1b2c3d4e5f"),
			404,
			CODES.pictureNotFound
		);
		await expectError(
			await thumbnail("PUT", "not-a-key"),
			400,
			"VALIDATION_ERROR"
		);
	});
});

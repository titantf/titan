// HTTP tests of screenshots sent from a map's page (#426): only for a map we
// know, accepted into that map's gallery and not onto the We Are Titan wall,
// and seen by players only once staff accepted them.
import { beforeAll, describe, expect, test } from "bun:test";

import type { GalleryPage } from "@hype/contracts/gallery";
import { GALLERY_SUBMISSION_ERROR_CODES as CODES } from "@hype/contracts/gallery-submissions";
import {
	galleryDecisionSchema,
	galleryMySubmissionsSchema,
} from "@hype/contracts/gallery-submissions-schemas";

import {
	accept,
	call,
	db,
	expectError,
	inbox,
	makeUser,
	media,
	newShot,
	PUBLIC_URL,
	pending,
	registerSubmissionSuite,
	reject,
	type ShotOptions,
	staffLog,
	submit,
	submitted,
} from "../services/gallery/testing/kit";

const MAP = "koth_shotmap_a1";
const OTHER_MAP = "koth_shotmap_b1";

registerSubmissionSuite();

beforeAll(async () => {
	await db.MapEntryModel.create([{ name: MAP }, { name: OTHER_MAP }]);
});

const gallery = async (path: string): Promise<GalleryPage> => {
	const res = await call("GET", `/api/gallery/${path}`);
	expect(res.status).toBe(200);
	return (await res.json()) as GalleryPage;
};
const ofMap = async () => (await gallery(`maps?map=${MAP}&order=added`)).images;

describe("sending one from a map's page", () => {
	test("sign in first, and only for a map we know", async () => {
		const shot = { map: MAP, place: "map" };
		await expectError(await submit(null, newShot(), shot), 401, "UNAUTHORIZED");
		const player = await makeUser();
		const unknown = await submit(player, newShot(), {
			map: "koth_nobody_knows_this",
			place: "map",
		});
		await expectError(unknown, 422, CODES.unknownMap);
		await expectError(
			await submit(player, newShot(), { place: "map" }),
			422,
			CODES.unknownMap
		);
		await expectError(
			await submit(player, newShot(), { map: MAP, place: "front page" }),
			400,
			"VALIDATION_ERROR"
		);
		expect(pending.size).toBe(0);
	});

	test("it waits for staff: its sender sees it, the gallery does not", async () => {
		const [player, other] = await Promise.all([makeUser(), makeUser()]);
		const sent = await submitted(player, {
			map: MAP.toUpperCase(),
			place: "map",
		});
		expect(sent).toMatchObject({ map: MAP, place: "map", status: "pending" });
		const mine = galleryMySubmissionsSchema.parse(
			await (await call("GET", "/mine", player)).json()
		);
		expect(mine.items.map((item) => item.id)).toEqual([sent.id]);
		expect((await call("GET", sent.imageUrl, player)).status).toBe(200);
		expect((await call("GET", sent.imageUrl, other)).status).toBe(404);
		expect(await ofMap()).toEqual([]);
	});

	test("one without a place goes to the wall, as before", async () => {
		const sent = await submitted(await makeUser(), { map: MAP });
		expect(sent).toMatchObject({ map: MAP, place: "wall" });
	});

	test("the same file can hang on both, but only once in each", async () => {
		const player = await makeUser();
		const bytes = newShot();
		await submitted(player, { map: MAP, place: "map" }, bytes);
		await submitted(player, { map: MAP }, bytes);
		await expectError(
			await submit(player, bytes, { map: MAP, place: "map" }),
			409,
			CODES.duplicate
		);
	});
});

describe("the staff answer", () => {
	test("accepted: in the map's gallery, not on the wall", async () => {
		const [player, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const sent = await submitted(player, {
			caption: "Last point",
			map: MAP,
			place: "map",
		});
		const res = await accept(mod, sent.id);
		expect(res.status).toBe(200);
		const { submission } = galleryDecisionSchema.parse(await res.json());
		const key = submission.galleryKey as string;
		expect(await ofMap()).toEqual([
			expect.objectContaining({
				caption: "Last point",
				credit: { name: player.name, userId: player.id },
				id: key,
				map: MAP,
			}),
		]);
		const wall = await gallery("weare?order=added");
		expect(wall.images.some(({ id }) => id === key)).toBe(false);
		expect([...media.keys()].sort()).toEqual(
			[
				`gallery/maps/1600/${key}.webp`,
				`gallery/maps/480/${key}.webp`,
				`gallery/maps/960/${key}.webp`,
				`gallery/maps/orig/${key}.webp`,
			].sort()
		);
		expect(pending.size).toBe(0);
		expect(await inbox(player)).toEqual([
			`Screenshot accepted: Your screenshot is in the gallery of ${MAP} now.`,
		]);
		expect(await staffLog(`into the gallery of ${MAP} as ${key}`)).toBe(1);
		const image = await call("GET", sent.imageUrl, player);
		expect(image.headers.get("location")).toBe(
			`${PUBLIC_URL}/gallery/maps/1600/${key}.webp`
		);
		const gone = await call("DELETE", `/${sent.id}`, player);
		expect(await expectError(gone, 409, CODES.alreadyDecided)).toContain(
			"map's gallery"
		);
	});

	test("staff cannot accept it without a map; it keeps waiting", async () => {
		const [player, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const sent = await submitted(player, { map: MAP, place: "map" });
		for (const map of [null, "koth_nobody_knows_this"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one try after another
			await expectError(
				await accept(mod, sent.id, { map }),
				422,
				CODES.unknownMap
			);
		}
		const row = await db.GallerySubmissionModel.findById(sent.id).lean();
		expect(row?.status).toBe("pending");
		expect(media.size).toBe(0);
	});

	test("rejected: the player reads why, nothing is shown", async () => {
		const [player, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const before = (await ofMap()).length;
		const sent = await submitted(player, { map: MAP, place: "map" });
		expect((await reject(mod, sent.id)).status).toBe(200);
		expect(await ofMap()).toHaveLength(before);
		const [note] = await inbox(player);
		expect(note).toContain(`was not added to the gallery of ${MAP}. Reason: `);
	});
});

describe("the same picture from two players", () => {
	const pair = async (first: ShotOptions, second: ShotOptions) => {
		const [one, two, mod] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser("mod"),
		]);
		const bytes = newShot();
		const shown = await submitted(one, first, bytes);
		const waiting = await submitted(two, second, bytes);
		expect((await accept(mod, shown.id)).status).toBe(200);
		return { mod, shown, two, waiting };
	};
	const statusOf = async (id: string) =>
		(await db.GallerySubmissionModel.findById(id).lean())?.status;

	test("shown already: the second player is accepted too", async () => {
		const { mod, two, waiting } = await pair({}, {});
		expect((await accept(mod, waiting.id)).status).toBe(200);
		expect(await inbox(two)).toHaveLength(1);
	});

	test("taken down: it is not accepted, and staff can reject it", async () => {
		const { mod, shown, two, waiting } = await pair({}, {});
		const down = await call("POST", `/admin/${shown.id}/take-down`, mod);
		expect(down.status).toBe(200);
		expect(
			await expectError(
				await accept(mod, waiting.id),
				409,
				CODES.alreadyDecided
			)
		).toContain("taken down");
		expect(await inbox(two)).toEqual([]);
		expect(await statusOf(waiting.id)).toBe("pending");
		expect((await reject(mod, waiting.id)).status).toBe(200);
	});

	test("in another map's gallery: it is not accepted for this one", async () => {
		const { mod, two, waiting } = await pair(
			{ map: MAP, place: "map" },
			{ map: OTHER_MAP, place: "map" }
		);
		expect(
			await expectError(
				await accept(mod, waiting.id),
				409,
				CODES.alreadyDecided
			)
		).toContain(MAP);
		expect(await inbox(two)).toEqual([]);
		expect(await statusOf(waiting.id)).toBe("pending");
	});
});

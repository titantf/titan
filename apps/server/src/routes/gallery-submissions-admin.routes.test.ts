// HTTP tests of the staff side of screenshot submissions
// (/api/gallery/submissions/admin): who may look and decide, accepting onto
// the We Are Titan wall, rejecting with a reason, stopping a player, the
// queue count, and what deleting an account leaves on the wall.
import { describe, expect, test } from "bun:test";

import {
	GALLERY_SUBMISSION_ERROR_CODES as CODES,
	galleryLastYear,
} from "@hype/contracts/gallery-submissions";
import {
	galleryAdminPageSchema,
	galleryBansSchema,
	galleryDecisionSchema,
	galleryMySubmissionsSchema,
} from "@hype/contracts/gallery-submissions-schemas";

import {
	accept,
	call,
	db,
	expectError,
	failures,
	inbox,
	makeUser,
	media,
	newShot,
	PUBLIC_URL,
	pending,
	registerSubmissionSuite,
	reject,
	type SessionUser,
	setOpen,
	staffLog,
	submit,
	submitted,
} from "../services/gallery/testing/kit";

const { eraseAccount } = await import("../services/core/account-data/delete");
const { pendingKey } = await import("../services/gallery/submissions-storage");

registerSubmissionSuite();

interface WallImage {
	caption?: string;
	credit?: { name: string; userId?: string };
	id: string;
	map?: string;
	name: string;
	year?: number;
}

const wall = async (query = ""): Promise<WallImage[]> => {
	const res = await call("GET", `/api/gallery/weare?limit=60${query}`);
	expect(res.status).toBe(200);
	return ((await res.json()) as { images: WallImage[] }).images;
};
const onWall = async (key: string) =>
	(await wall()).find((image) => image.id === key);

const queue = async (staff: SessionUser, query = "") =>
	galleryAdminPageSchema.parse(
		await (await call("GET", `/admin${query}`, staff)).json()
	);

const mine = async (user: SessionUser) =>
	galleryMySubmissionsSchema.parse(
		await (await call("GET", "/mine", user)).json()
	);

describe("who may review", () => {
	test("players and helpers below mod get 403, signed out 401", async () => {
		const [owner, stranger] = await Promise.all([makeUser(), makeUser()]);
		const { id } = await submitted(owner);
		const tries: [method: string, path: string, json?: object][] = [
			["GET", "/admin"],
			["POST", `/admin/${id}/accept`, {}],
			["POST", `/admin/${id}/reject`, { reason: "rules" }],
			["POST", `/admin/${id}/take-down`],
			["POST", "/admin/pictures/weare/0a1b2c3d4e5f/take-down"],
			["GET", "/admin/bans"],
			["PUT", `/admin/bans/${stranger.id}`, { reason: "spam" }],
			["DELETE", `/admin/bans/${stranger.id}`],
			["PUT", "/admin/map-pictures/0a1b2c3d4e5f/thumbnail"],
			["DELETE", "/admin/map-pictures/0a1b2c3d4e5f/thumbnail"],
		];
		for (const [method, path, json] of tries) {
			for (const user of [owner, stranger]) {
				// biome-ignore lint/performance/noAwaitInLoops: one try after another
				const res = await call(method, path, user, { json });
				await expectError(res, 403, "FORBIDDEN");
			}
			await expectError(
				await call(method, path, null, { json }),
				401,
				"UNAUTHORIZED"
			);
		}
		expect((await mine(owner)).items.at(0)?.status).toBe("pending");
		expect(await wall()).toEqual([]);
	});
});

describe("the queue", () => {
	test("oldest first, with the player's history, and counted for staff", async () => {
		const [owner, other, mod] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser("mod"),
		]);
		await db.GallerySubmissionModel.deleteMany({});
		const first = await submitted(owner, { name: "my holiday.png" });
		const second = await submitted(other);
		const third = await submitted(owner);
		await reject(mod, third.id);
		const page = await queue(mod);
		expect(page.items.map((item) => item.id)).toEqual([first.id, second.id]);
		expect(page.pending).toBe(2);
		expect(page.items[0]).toMatchObject({
			fileName: "my holiday.png",
			uploader: {
				banned: false,
				history: { accepted: 0, pending: 1, rejected: 1 },
				id: owner.id,
			},
		});
		const past = await queue(mod, `?status=rejected&userId=${owner.id}`);
		expect(past.items.map((item) => item.decidedBy?.id)).toEqual([mod.id]);

		const count = async () =>
			(
				(await (await call("GET", "/api/admin/queues", mod)).json()) as {
					gallerySubmissions: number | null;
				}
			).gallerySubmissions;
		expect(await count()).toBe(2);
		// No storage: no count, so the site hides the whole page.
		setOpen(false);
		expect(await count()).toBeNull();
	});
});

describe("accept", () => {
	test("puts it on the wall with the player's name and tells them", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const sent = await submitted(owner, {
			caption: "Thsi one",
			map: "koth_harvest_final",
			name: "my real name.png",
		});
		const res = await accept(mod, sent.id, { caption: "This one" });
		expect(res.status).toBe(200);
		const { submission } = galleryDecisionSchema.parse(await res.json());
		const key = submission.galleryKey as string;
		expect(submission).toMatchObject({
			caption: "This one",
			decidedBy: { id: mod.id },
			status: "accepted",
		});
		// The file name a player chose never reaches the public wall.
		expect(await onWall(key)).toMatchObject({
			caption: "This one",
			credit: { name: owner.name, userId: owner.id },
			map: "koth_harvest_final",
			name: `${key}.webp`,
		});
		expect([...media.keys()].sort()).toEqual(
			[
				`gallery/weare/1600/${key}.webp`,
				`gallery/weare/480/${key}.webp`,
				`gallery/weare/960/${key}.webp`,
				`gallery/weare/orig/${key}.webp`,
			].sort()
		);
		expect(pending.size).toBe(0);
		expect(await inbox(owner)).toEqual([
			"Screenshot accepted: Your screenshot is on the We Are Titan wall now.",
		]);
		expect(await staffLog(`accepted screenshot submission ${sent.id}`)).toBe(1);
		const image = await call("GET", sent.imageUrl, owner);
		expect(image.status).toBe(302);
		expect(image.headers.get("location")).toBe(
			`${PUBLIC_URL}/gallery/weare/1600/${key}.webp`
		);
		// Decided is decided.
		await expectError(await accept(mod, sent.id), 409, CODES.alreadyDecided);
		await expectError(await reject(mod, sent.id), 409, CODES.alreadyDecided);
	});

	test("the wall files it under the player's year; staff can change the year", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const steam = "20190504120000_1.jpg";
		const kept = await submitted(owner, { name: steam, years: [2019] });
		const tagged = await submitted(owner, { years: [2015] });
		const fixed = await submitted(owner, { name: steam, years: [2019] });
		const put = async (id: string, json?: object) => {
			const res = await accept(mod, id, json);
			expect(res.status).toBe(200);
			return galleryDecisionSchema.parse(await res.json()).submission;
		};
		const changed = await put(fixed.id, { year: 2012 });
		expect(changed.year).toBe(2012);
		const { galleryKey: keptKey } = await put(kept.id);
		const { galleryKey: taggedKey } = await put(tagged.id);
		// Steam's name has the day; it stays while it is in the tagged year.
		const [first] = await wall("&year=2019");
		expect(first).toMatchObject({ id: keptKey, name: steam });
		expect(first?.year).toBeUndefined();
		expect(await wall("&year=2015")).toEqual([
			expect.objectContaining({ id: taggedKey, year: 2015 }),
		]);
		expect(await wall("&year=2012")).toEqual([
			expect.objectContaining({
				id: changed.galleryKey,
				name: `${changed.galleryKey}.webp`,
				year: 2012,
			}),
		]);
		// What was added last comes first, whatever its year, and is not cached.
		const added = await call("GET", "/api/gallery/weare?order=added&limit=1");
		expect(added.headers.get("cache-control")).toContain("no-store");
		expect(await added.json()).toMatchObject({
			images: [{ id: taggedKey }],
			nextCursor: null,
		});
		const next = galleryLastYear() + 1;
		const late = await submitted(owner);
		await expectError(
			await accept(mod, late.id, { year: next }),
			400,
			"VALIDATION_ERROR"
		);
	});

	test("a player who keeps their name off the wall is not named", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const sent = await submitted(owner, { showName: false });
		const res = await accept(mod, sent.id);
		const { submission } = galleryDecisionSchema.parse(await res.json());
		const image = await onWall(submission.galleryKey as string);
		expect(image).toBeDefined();
		expect(image?.credit).toBeUndefined();
	});

	test("the public bucket fails: still waiting, nothing on the wall, then it works", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const before = (await wall()).length;
		const sent = await submitted(owner);
		failures.media = true;
		expect((await accept(mod, sent.id)).status).toBeGreaterThanOrEqual(500);
		expect((await mine(owner)).items.at(0)?.status).toBe("pending");
		expect(await wall()).toHaveLength(before);
		expect(await inbox(owner)).toEqual([]);
		failures.media = false;
		expect((await accept(mod, sent.id)).status).toBe(200);
		expect(await wall()).toHaveLength(before + 1);
	});

	test("two staff at once: one wins, one picture on the wall", async () => {
		const [owner, mod, admin] = await Promise.all([
			makeUser(),
			makeUser("mod"),
			makeUser("admin"),
		]);
		const before = (await wall()).length;
		const sent = await submitted(owner);
		const answers = await Promise.all([
			accept(mod, sent.id),
			accept(admin, sent.id),
		]);
		expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
		expect(await wall()).toHaveLength(before + 1);
		expect(await inbox(owner)).toHaveLength(1);
	});

	test("the file is gone after its week: 410, and it can still be rejected", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const sent = await submitted(owner);
		pending.delete(pendingKey(sent.id));
		await expectError(await accept(mod, sent.id), 410, CODES.fileGone);
		expect((await reject(mod, sent.id)).status).toBe(200);
	});
});

describe("reject", () => {
	test("with a reason the player reads; the file is deleted; it can be sent again", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const shot = newShot();
		const sent = await submitted(owner, {}, shot);
		await expectError(
			await reject(mod, sent.id, { reason: "other" }),
			400,
			"VALIDATION_ERROR"
		);
		const res = await reject(mod, sent.id, {
			note: "Turn the HUD off",
			reason: "menus",
		});
		expect(res.status).toBe(200);
		expect(pending.size).toBe(0);
		const said = "Mostly menus, HUD or the scoreboard";
		expect((await mine(owner)).items.at(0)).toMatchObject({
			rejectReason: `${said}. Turn the HUD off`,
			status: "rejected",
		});
		expect(await inbox(owner)).toEqual([
			`Screenshot not accepted: Your screenshot was not added to the wall. Reason: ${said}: Turn the HUD off`,
		]);
		expect(await staffLog(`rejected screenshot submission ${sent.id}`)).toBe(1);
		await submitted(owner, {}, shot);
	});

	test("an unknown submission: 404", async () => {
		const mod = await makeUser("mod");
		await expectError(await reject(mod, "a".repeat(24)), 404, CODES.notFound);
	});
});

describe("taking down", () => {
	const takeDown = (staff: SessionUser, id: string) =>
		call("POST", `/admin/${id}/take-down`, staff);
	const takeDownPicture = (staff: SessionUser, set: string, key: string) =>
		call("POST", `/admin/pictures/${set}/${key}/take-down`, staff);

	test("an accepted one leaves the wall, and its player's list says so", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const sent = await submitted(owner);
		await expectError(await takeDown(mod, sent.id), 409, CODES.alreadyDecided);
		const { submission } = galleryDecisionSchema.parse(
			await (await accept(mod, sent.id)).json()
		);
		const key = submission.galleryKey as string;
		expect(await onWall(key)).toBeDefined();
		// The second click changes nothing.
		for (let click = 0; click < 2; click += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one click after another
			const res = await takeDown(mod, sent.id);
			expect(res.status).toBe(200);
			expect(
				galleryDecisionSchema.parse(await res.json()).submission
			).toMatchObject({
				galleryKey: null,
				status: "accepted",
				takenDown: true,
			});
		}
		expect(await onWall(key)).toBeUndefined();
		expect((await mine(owner)).items.at(0)).toMatchObject({
			galleryKey: null,
			status: "accepted",
			takenDown: true,
		});
		expect(await staffLog(`took screenshot submission ${sent.id}`)).toBe(1);
		// The picture pack of Titan Desktop is made again.
		expect(
			await db.DelayedJobModel.countDocuments({ name: "weare-pack" })
		).toBe(1);
	});

	test("an unknown submission: 404", async () => {
		const mod = await makeUser("mod");
		await expectError(await takeDown(mod, "a".repeat(24)), 404, CODES.notFound);
	});

	test("by its picture (#2062): a player's goes with its submission", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const sent = await submitted(owner);
		const { submission } = galleryDecisionSchema.parse(
			await (await accept(mod, sent.id)).json()
		);
		const key = submission.galleryKey as string;
		for (let click = 0; click < 2; click += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one click after another
			const res = await takeDownPicture(mod, "weare", key);
			expect(res.status).toBe(200);
			expect(await res.json()).toEqual({ takenDown: true });
		}
		expect(await onWall(key)).toBeUndefined();
		expect((await mine(owner)).items.at(0)?.takenDown).toBe(true);
		expect(await staffLog(`took screenshot submission ${sent.id}`)).toBe(1);
	});

	test("by its picture: one of the archive is hidden, an unknown one 404", async () => {
		const mod = await makeUser("mod");
		const key = "0a1b2c3d4e5f";
		const { _id } = await db.GalleryImageModel.create({
			height: 1080,
			key,
			name: "20200101000001_1.jpg",
			set: "history",
			source: "archive",
			takenAt: new Date("2020-01-01T00:00:00Z"),
			width: 1920,
		});
		// The same key on the other wall is another picture.
		await expectError(
			await takeDownPicture(mod, "weare", key),
			404,
			CODES.pictureNotFound
		);
		for (let click = 0; click < 2; click += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one click after another
			const res = await takeDownPicture(mod, "history", key);
			expect(res.status).toBe(200);
		}
		const row = await db.GalleryImageModel.findById(_id).lean();
		expect(row?.hidden).toBe(true);
		expect(String(row?.hiddenBy)).toBe(mod.id);
		expect(await staffLog(`took gallery picture ${key}`)).toBe(1);
	});
});

describe("stopping a player", () => {
	test("they read why, cannot send, and can again once let back", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const path = `/admin/bans/${owner.id}`;
		const put = await call("PUT", path, mod, {
			json: { reason: "Sends in memes" },
		});
		expect(put.status).toBe(200);
		expect((await mine(owner)).ban).toEqual({ reason: "Sends in memes" });
		await expectError(await submit(owner, newShot()), 403, CODES.banned);
		const bans = galleryBansSchema.parse(
			await (await call("GET", "/admin/bans", mod)).json()
		);
		expect(bans.items).toEqual([
			expect.objectContaining({
				by: expect.objectContaining({ id: mod.id }),
				reason: "Sends in memes",
				user: expect.objectContaining({ id: owner.id }),
			}),
		]);
		expect((await call("DELETE", path, mod)).status).toBe(200);
		await submitted(owner);
		await expectError(
			await call("PUT", `/admin/bans/${"b".repeat(24)}`, mod, {
				json: { reason: "Nobody" },
			}),
			404,
			"PLAYER_NOT_FOUND"
		);
	});
});

describe("deleting the account", () => {
	test("the picture stays on the wall without their name; the rest goes", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const kept = await submitted(owner);
		const res = await accept(mod, kept.id);
		const { submission } = galleryDecisionSchema.parse(await res.json());
		await submitted(owner);
		const userId = new db.mongoose.Types.ObjectId(owner.id);
		const tally = await eraseAccount({ steamId: owner.steamId, userId });
		expect(tally.failed).toEqual([]);
		const image = await onWall(submission.galleryKey as string);
		expect(image).toBeDefined();
		expect(image?.credit).toBeUndefined();
		expect(await db.GallerySubmissionModel.countDocuments({ userId })).toBe(0);
	});
});

// HTTP tests of the player's side of screenshot submissions
// (/api/gallery/submissions): open or closed, sending one in, what is
// refused, the daily limit, and who may see a picture that waits for staff.
// Staff decisions are in gallery-submissions-admin.routes.test.ts.
import { describe, expect, test } from "bun:test";

import {
	GALLERY_SUBMISSION_ERROR_CODES as CODES,
	galleryLastYear,
	GALLERY_SUBMISSION_LIMITS as LIMITS,
} from "@hype/contracts/gallery-submissions";
import {
	galleryMySubmissionsSchema,
	gallerySubmissionsOpenSchema,
} from "@hype/contracts/gallery-submissions-schemas";
import {
	call,
	db,
	expectError,
	failures,
	makeUser,
	newShot,
	pending,
	registerSubmissionSuite,
	type SessionUser,
	setOpen,
	submit,
	submitted,
} from "../services/gallery/testing/kit";
import {
	animatedWebp,
	asText,
	jpegWithExif,
	NOT_PICTURES,
	PLANTED,
	png,
	pngClaiming,
	pngSized,
	webp,
} from "../services/page-background/testing/pictures";

const { submissionAlert } = await import(
	"../services/gallery/submissions-alert"
);

registerSubmissionSuite();

const mine = async (user: SessionUser) =>
	galleryMySubmissionsSchema.parse(
		await (await call("GET", "/mine", user)).json()
	);

describe("open or closed", () => {
	test("no storage: open false, nothing can be sent or seen", async () => {
		const user = await makeUser();
		const sent = await submitted(user);
		setOpen(false);
		const status = await call("GET", "/status");
		expect(status.status).toBe(200);
		expect(gallerySubmissionsOpenSchema.parse(await status.json()).open).toBe(
			false
		);
		await expectError(await submit(user, newShot()), 503, CODES.closed);
		await expectError(
			await call("GET", `/${sent.id}/image`, user),
			404,
			CODES.notFound
		);
		expect((await mine(user)).open).toBe(false);
	});

	test("set up: open, with the limits, for everybody", async () => {
		const body = gallerySubmissionsOpenSchema.parse(
			await (await call("GET", "/status")).json()
		);
		expect(body).toEqual({
			limits: {
				minHeight: 720,
				minWidth: 1280,
				perDay: LIMITS.perDay,
				uploadBytes: LIMITS.uploadBytes,
			},
			open: true,
			videos: true,
		});
	});
});

describe("sending one in", () => {
	test("201, waiting for staff, and listed under the player", async () => {
		const user = await makeUser();
		const sent = await submitted(user, {
			caption: "  Last man standing  ",
			map: "pl_upward",
			years: [2022],
		});
		expect(sent).toMatchObject({
			caption: "Last man standing",
			galleryKey: null,
			height: 720,
			map: "pl_upward",
			rejectReason: null,
			showName: true,
			status: "pending",
			year: 2022,
		});
		const list = await mine(user);
		expect(list.items.map((item) => item.id)).toEqual([sent.id]);
		expect(list.usedToday).toBe(1);
		expect(list.ban).toBeNull();
		// Not on the public wall.
		const wall = await (await call("GET", "/api/gallery/weare")).text();
		expect(wall).not.toContain("Last man standing");
	});

	test("the kept file is a WebP without the camera data or text of the upload", async () => {
		const user = await makeUser();
		const photo = await jpegWithExif(1300, 731);
		expect(asText(photo)).toContain(PLANTED);
		await submitted(user, { name: "me.jpg", type: "image/jpeg" }, photo);
		await submitted(user, {}, png(1300, 732, { metadata: true }));
		const kept = [...pending.values()].map(asText);
		expect(kept).toHaveLength(2);
		for (const file of kept) {
			expect(file.slice(0, 4)).toBe("RIFF");
			expect(file.slice(8, 12)).toBe("WEBP");
			expect(file).not.toContain(PLANTED);
			expect(file).not.toContain("EXIF");
			expect(file).not.toContain("ICCP");
		}
	});

	test("a WebP is taken whatever its name and type say; the name can stay off", async () => {
		const user = await makeUser();
		const sent = await submitted(
			user,
			{ name: "notes.txt", showName: false, type: "text/plain" },
			new Uint8Array(await webp(1400, 800))
		);
		expect([sent.width, sent.height, sent.showName]).toEqual([
			1400,
			800,
			false,
		]);
	});
});

describe("refused", () => {
	test("signed out 401, cross-site 403, banned from the site 403", async () => {
		await expectError(await submit(null, newShot()), 401, "UNAUTHORIZED");
		const user = await makeUser();
		await expectError(
			await submit(user, newShot(), { origin: false }),
			403,
			"CSRF"
		);
		await db.UserModel.updateOne({ _id: user.id }, { $set: { banned: true } });
		await expectError(await submit(user, newShot()), 403, "BANNED");
		expect(pending.size).toBe(0);
	});

	test("not a picture: 415, whatever it is called", async () => {
		const user = await makeUser();
		for (const { bytes } of NOT_PICTURES) {
			// biome-ignore lint/performance/noAwaitInLoops: one upload after another
			await expectError(await submit(user, bytes), 415, CODES.notAPicture);
		}
	});

	test("over the size limit 413, too small, too big or animated 422", async () => {
		const user = await makeUser();
		await expectError(
			await submit(user, pngSized(LIMITS.uploadBytes + 1)),
			413,
			CODES.tooLarge
		);
		await expectError(await submit(user, png(1279, 720)), 422, CODES.tooSmall);
		// A header that claims far more pixels than a screen has.
		await expectError(
			await submit(user, pngClaiming(30_000, 30_000)),
			422,
			CODES.dimensions
		);
		await expectError(await submit(user, animatedWebp()), 422, CODES.animated);
		// Nothing refused counts against the day.
		expect((await mine(user)).usedToday).toBe(0);
	});

	test("without 'I took this myself', or with a made-up map name: 400", async () => {
		const user = await makeUser();
		await expectError(
			await submit(user, newShot(), { own: null }),
			400,
			"VALIDATION_ERROR"
		);
		await expectError(
			await submit(user, newShot(), { map: "../secret" }),
			400,
			"VALIDATION_ERROR"
		);
	});

	test("no year, two years, or a year TF2 did not exist in: 400", async () => {
		const user = await makeUser();
		// The new year is open hours before it starts in UTC.
		const next = galleryLastYear() + 1;
		for (const years of [[], [2021, 2022], [2006], [next], ["2022a"], [""]]) {
			// biome-ignore lint/performance/noAwaitInLoops: one try after another
			const res = await submit(user, newShot(), { years });
			await expectError(res, 400, "VALIDATION_ERROR");
		}
		expect(pending.size).toBe(0);
		// Both ends of the list are fine.
		expect((await submitted(user, { years: [2007] })).year).toBe(2007);
		expect((await submitted(user, { years: [next - 1] })).year).toBe(next - 1);
	});

	test("the same screenshot twice: 409; after an upload that never finished: taken", async () => {
		const user = await makeUser();
		const shot = newShot();
		const sent = await submitted(user, {}, shot);
		await expectError(await submit(user, shot), 409, CODES.duplicate);
		// The server stopped before the file was kept, an hour ago.
		await db.GallerySubmissionModel.collection.updateOne(
			{ _id: new db.mongoose.Types.ObjectId(sent.id) },
			{
				$set: { createdAt: new Date(Date.now() - 3_600_000) },
				$unset: { storedAt: 1 },
			}
		);
		await submitted(user, {}, shot);
	});

	test("the bucket fails: an error, and nothing counts", async () => {
		const user = await makeUser();
		failures.pending = true;
		expect((await submit(user, newShot())).status).toBeGreaterThanOrEqual(500);
		failures.pending = false;
		expect(await mine(user)).toMatchObject({ items: [], usedToday: 0 });
	});

	test(`more than ${LIMITS.perDay} a day: 429, also when sent at the same time`, async () => {
		const user = await makeUser();
		for (let i = 1; i < LIMITS.perDay; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: fills the day up to one left
			await submitted(user);
		}
		const answers = await Promise.all(
			[newShot(), newShot(), newShot()].map((shot) => submit(user, shot))
		);
		expect(
			answers.filter((res) => res.status === 201).length
		).toBeLessThanOrEqual(1);
		await db.GallerySubmissionModel.deleteMany({ userId: user.id });
		for (let i = 0; i < LIMITS.perDay; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: fills the whole day
			await db.GallerySubmissionModel.create({
				bytes: 1,
				galleryKey: String(i).padStart(12, "0"),
				height: 720,
				sha256: String(i).padStart(64, "0"),
				status: "rejected",
				storedAt: new Date(),
				takenAt: new Date(),
				userId: user.id,
				width: 1280,
			});
		}
		await db.RateLimitModel.deleteMany({});
		await expectError(await submit(user, newShot()), 429, CODES.dailyLimit);
	});
});

describe("the alert to staff", () => {
	test("says who, which year and where to review it, without the picture", async () => {
		const user = await makeUser();
		const sent = await submitted(user, { map: "pl_upward", years: [2022] });
		const alert = submissionAlert(sent, user.name);
		expect(alert).toMatchObject({
			description: "Year 2022. Map pl_upward",
			path: "/admin/gallery",
			title: `New screenshot for the photo wall from ${user.name}`,
		});
		expect(JSON.stringify(alert)).not.toContain(sent.id);
	});
});

describe("a picture that waits for staff", () => {
	test("only its player and staff can open it", async () => {
		const [owner, stranger, mod] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser("mod"),
		]);
		const { imageUrl } = await submitted(owner);
		for (const viewer of [owner, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: one viewer after another
			const res = await call("GET", imageUrl, viewer);
			expect(res.status).toBe(200);
			expect(res.headers.get("content-type")).toBe("image/webp");
			expect(res.headers.get("cache-control")).toContain("private");
			expect(res.headers.get("x-content-type-options")).toBe("nosniff");
		}
		// The same answer as for a picture that does not exist.
		await expectError(
			await call("GET", imageUrl, stranger),
			404,
			CODES.notFound
		);
		await expectError(await call("GET", imageUrl), 401, "UNAUTHORIZED");
		expect((await mine(stranger)).items).toEqual([]);
	});
});

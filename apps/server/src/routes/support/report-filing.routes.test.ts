// Reports as the site files them, end to end through the app: a player report
// opened for one player (#2061) and a report of a gallery picture (#2062),
// with what staff then read of them.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/routes/support/report-filing.routes.test.ts
import { describe, expect, test } from "bun:test";
import type { ReportDetail } from "@hype/contracts/admin-reports";
import { GalleryImageModel, PlayerReportModel, RateLimitModel } from "@hype/db";

import type { SessionUser } from "../../testing/session-users";
import { errorCode } from "../../testing/test-client";
import { loadParityAdminSuite } from "../admin/parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();

const FORM = {
	description: "Aims through walls",
	evidence: "https://youtu.be/dQw4w9WgXcQ",
	identity: "[U:1:22202]",
	nickname: "Typed Name",
};

const filePlayer = (user: SessionUser, fields: object = {}) =>
	call("POST", "/api/support/reports/player", {
		body: { ...FORM, ...fields },
		user,
	});

const filePicture = (user: SessionUser, targetId: string) =>
	call("POST", "/api/support/reports", {
		body: { reason: "Not from our servers", targetId, type: "gallery_picture" },
		user,
	});

async function numberOf(res: Response): Promise<number> {
	expect(res.status).toBe(201);
	return ((await res.json()) as { number: number }).number;
}

async function detailOf(number: number): Promise<ReportDetail> {
	const res = await call("GET", `/api/support/admin/reports/${number}`, {
		user: staff.mod,
	});
	expect(res.status).toBe(200);
	return (await res.json()) as ReportDetail;
}

describe("a report of a chosen player (#2061)", () => {
	test("names the player of the Steam ID, whatever name was sent", async () => {
		const [reporter, cheater] = await Promise.all([
			makeUser("user"),
			makeUser("user", "Real Cheater"),
		]);
		const number = await numberOf(
			await filePlayer(reporter, { steamId: cheater.steamId })
		);
		const report = await detailOf(number);
		expect(report.about).toEqual({
			id: "real cheater",
			steamId: cheater.steamId,
			type: "player",
		});
		expect(report.subject).toBe("Player Report (Real Cheater)");
		expect(report.message).toContain(cheater.steamId);
		const stored = await PlayerReportModel.findOne({ number }).lean();
		expect(stored?.ref?.steamId).toBe(cheater.steamId);
	});

	test("without a Titan account the typed name stays, with the Steam ID", async () => {
		const reporter = await makeUser("user");
		const steamId = "76561198299999999";
		const report = await detailOf(
			await numberOf(await filePlayer(reporter, { steamId }))
		);
		expect(report.about).toMatchObject({ id: "typed name", steamId });
	});

	test("typed by hand it holds no Steam ID", async () => {
		const reporter = await makeUser("user");
		const report = await detailOf(await numberOf(await filePlayer(reporter)));
		expect(report.about).toEqual({ id: "typed name", type: "player" });
	});

	test("not on yourself, and only with a real Steam ID", async () => {
		const reporter = await makeUser("user");
		const self = await filePlayer(reporter, { steamId: reporter.steamId });
		expect(self.status).toBe(400);
		expect(await errorCode(self)).toBe("CANNOT_REPORT_SELF");
		const bad = await filePlayer(reporter, { steamId: "123" });
		expect(bad.status).toBe(400);
		expect(await errorCode(bad)).toBe("VALIDATION_ERROR");
		expect(await PlayerReportModel.exists({ userId: reporter.id })).toBeNull();
	});
});

describe("a report of a gallery picture (#2062)", () => {
	async function makePicture(key: string): Promise<string> {
		await GalleryImageModel.create({
			height: 1080,
			key,
			name: "20200101000001_1.jpg",
			set: "history",
			source: "archive",
			takenAt: new Date("2020-01-01T00:00:00Z"),
			width: 1920,
		});
		return `history-${key}`;
	}

	test("one open report per player and picture; an unknown picture is 404", async () => {
		const [reporter, other] = await Promise.all([
			makeUser("user"),
			makeUser("user"),
		]);
		const id = await makePicture("0a1b2c3d4e01");
		await numberOf(await filePicture(reporter, id));
		const again = await filePicture(reporter, id);
		expect(again.status).toBe(409);
		expect(await errorCode(again)).toBe("ALREADY_REPORTED");
		await numberOf(await filePicture(other, id));
		for (const unknown of ["history-0a1b2c3d4eff", "weare-0a1b2c3d4e01", "x"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one try after another
			expect((await filePicture(reporter, unknown)).status).toBe(404);
		}
	});

	test("sent from two tabs at once it is one report", async () => {
		await RateLimitModel.createIndexes();
		const reporter = await makeUser("user");
		const id = await makePicture("0a1b2c3d4e03");
		const answers = await Promise.all([
			filePicture(reporter, id),
			filePicture(reporter, id),
		]);
		expect(answers.map((res) => res.status).sort()).toEqual([201, 409]);
		expect(
			await PlayerReportModel.countDocuments({
				"ref.id": id,
				userId: reporter.id,
			})
		).toBe(1);
	});

	test("staff see the picture and take it down; the report outlives it", async () => {
		const reporter = await makeUser("user");
		const key = "0a1b2c3d4e02";
		const id = await makePicture(key);
		const number = await numberOf(await filePicture(reporter, id));
		const { content } = await detailOf(number);
		expect(content?.item).toMatchObject({
			can: { remove: true, restore: false },
			href: `/history?photo=${key}`,
			state: "visible",
		});
		expect(content?.item?.picture?.url).toContain(`/history/960/${key}.webp`);

		const path = `/api/gallery/submissions/admin/pictures/history/${key}/take-down`;
		expect((await call("POST", path, { user: reporter })).status).toBe(403);
		expect((await call("POST", path, { user: staff.mod })).status).toBe(200);
		expect((await detailOf(number)).content?.item).toMatchObject({
			can: { remove: false, restore: false },
			href: null,
			removedBy: { id: staff.mod.id },
			state: "removedByStaff",
		});

		await GalleryImageModel.deleteOne({ key });
		const gone = await detailOf(number);
		expect(gone.content).toMatchObject({ item: null, type: "gallery_picture" });
		expect(gone.message).toContain("Not from our servers");
	});
});

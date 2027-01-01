// The hourly care of the staff votes, when one ban or one Workshop review
// fails: the ones after it are still looked after (#6485).
import { beforeAll, expect, spyOn, test } from "bun:test";
import {
	BanAppealModel,
	BanReviewModel,
	WorkshopReviewModel,
	WorkshopReviewSettingsModel,
	WorkshopSubmissionModel,
} from "@hype/db";

import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();
const { sweepBanReviews } = await import(
	"../../services/admin/ban-review-sweep"
);
const { createBanAppeal } = await import("../../services/support/ban-appeals");
const { openMissingReviews, sweepWorkshopReviews } = await import(
	"../../services/workshop-reviews/sweep"
);

/** When voters are reminded, and a ban of two days is over. */
const LATER = new Date(Date.now() + 49 * 3_600_000);

const fails = (() => {
	throw new Error("no answer");
}) as never;

beforeAll(async () => {
	await Promise.all(
		[
			BanReviewModel,
			WorkshopReviewModel,
			WorkshopReviewSettingsModel,
			WorkshopSubmissionModel,
		].map((model) => model.init())
	);
	await makeUser("mod");
	await makeUser("mod");
}, 60_000);

async function banned(expiresInDays: number) {
	const player = await makeUser("user");
	const res = await call("POST", `/api/admin/users/${player.id}/ban`, {
		body: { expiresInDays, reason: "aimbot in a ranked match" },
		user: staff.mod,
	});
	expect(res.status).toBe(200);
	return player;
}

test("a ban review that fails does not hold up later reviews and appeals", async () => {
	const first = await banned(60);
	const second = await banned(60);
	const over = await banned(2);
	const { number } = await createBanAppeal(
		{ name: over.name, role: "user", steamId: over.steamId, userId: over.id },
		"I was not cheating, please check the demo."
	);
	const reminded = async (userId: string) =>
		Boolean((await BanReviewModel.findOne({ userId }).lean())?.remindedAt);

	const spy = spyOn(BanReviewModel, "updateOne").mockImplementationOnce(fails);
	try {
		await expect(sweepBanReviews(LATER)).rejects.toThrow(
			"1 ban reviews or appeals could not be looked after"
		);
	} finally {
		spy.mockRestore();
	}
	expect(await reminded(first.id)).toBe(false);
	expect(await reminded(second.id)).toBe(true);
	expect((await BanAppealModel.findOne({ number }).lean())?.status).toBe(
		"accepted"
	);

	// The next run looks after the one that is left.
	expect((await sweepBanReviews(LATER)).reminded).toBe(1);
	expect(await reminded(first.id)).toBe(true);
});

test("a submission whose vote cannot be opened does not hold up the others", async () => {
	const player = await makeUser("user");
	const submit = async (title: string) => {
		const doc = await WorkshopSubmissionModel.create({
			itemDescription: "Glows in the dark.",
			itemFunction: "E7B53B",
			itemImage: "https://img.example/tag.png",
			itemName: `Name Tag: ${title}`,
			itemPrice: 450,
			itemRarity: "Rare",
			itemType: "Name Tag",
			result: "pending",
			title,
			type: "Item",
			userId: player.id,
		});
		return doc._id;
	};
	const running = await submit("Running");
	await openMissingReviews();
	const waiting = [await submit("Waiting 1"), await submit("Waiting 2")];
	const opened = () =>
		WorkshopReviewModel.countDocuments({ subjectId: { $in: waiting } });

	const spy = spyOn(WorkshopSubmissionModel, "findOne").mockImplementationOnce(
		fails
	);
	try {
		await expect(sweepWorkshopReviews(LATER)).rejects.toThrow(
			"1 staff votes on the Workshop could not be looked after"
		);
	} finally {
		spy.mockRestore();
	}
	expect(await opened()).toBe(1);
	const review = await WorkshopReviewModel.findOne({
		subjectId: running,
	}).lean();
	expect(review?.remindedAt).toBeTruthy();

	expect((await sweepWorkshopReviews(LATER)).opened).toBe(1);
	expect(await opened()).toBe(2);
});

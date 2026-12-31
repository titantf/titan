// The staff vote on the Workshop end to end (#1824): one vote never decides,
// two do; whoever made it has no say, whatever their role; a change clears the
// votes; two last votes at the same moment accept once; an overdue vote is for
// root; voters hear about it and see how many wait for them.
import { beforeAll, describe, expect, test } from "bun:test";
import type { WorkshopReviewDetail } from "@hype/contracts/workshop-reviews";
import {
	mongoose,
	NotificationModel,
	StoreItemChangeModel,
	StoreItemModel,
	WorkshopPlacementModel,
	WorkshopReviewModel,
	WorkshopReviewSettingsModel,
	WorkshopSubmissionModel,
} from "@hype/db";

import type { SessionUser } from "../../testing/session-users";
import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();
const { openMissingReviews, sweepWorkshopReviews } = await import(
	"../../services/workshop-reviews/sweep"
);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const REVIEWS = "/api/admin/workshop-reviews";
const WHY = "I tried it on the test server.";

let mod2: SessionUser;
let mod3: SessionUser;
let player: SessionUser;
let seq = 0;

beforeAll(async () => {
	await Promise.all(
		[
			WorkshopReviewModel,
			WorkshopReviewSettingsModel,
			WorkshopSubmissionModel,
			StoreItemModel,
			StoreItemChangeModel,
		].map((model) => model.init())
	);
	mod2 = await makeUser("mod");
	mod3 = await makeUser("mod");
	player = await makeUser("user");
}, 60_000);

const json = async <T>(res: Response) => (await res.json()) as T;
const problem = async (res: Response) => [
	res.status,
	(await json<{ error: { code: string } }>(res)).error.code,
];

/** A name tag by `by` that waits for staff; answers it and its vote. */
async function submitted(by: SessionUser = player) {
	seq += 1;
	const doc = await WorkshopSubmissionModel.create({
		itemDescription: "Glows in the dark.",
		itemFunction: "E7B53B",
		itemImage: "https://img.example/tag.png",
		itemName: `Name Tag: Vote ${seq}`,
		itemPrice: 450,
		itemRarity: "Rare",
		itemType: "Name Tag",
		result: "pending",
		title: `Vote Tag ${seq}`,
		type: "Item",
		userId: by.id,
	});
	const id = String(doc._id);
	await openMissingReviews();
	const row = await WorkshopReviewModel.findOne({ subjectId: id }).lean();
	return { id, name: `Name Tag: Vote ${seq}`, review: String(row?._id) };
}

const detail = async (review: string, user: SessionUser = staff.admin) =>
	await json<WorkshopReviewDetail>(
		await call("GET", `${REVIEWS}/${review}`, { user })
	);
const vote = (
	review: string,
	user: SessionUser,
	choice: "accept" | "decline" = "accept",
	revision = 1
) =>
	call("POST", `${REVIEWS}/${review}/vote`, {
		body: { choice, reason: WHY, revision },
		user,
	});
const decide = (review: string, user: SessionUser) =>
	call("POST", `${REVIEWS}/${review}/decide`, {
		body: { outcome: "accepted", reason: WHY, revision: 1 },
		user,
	});
const resultOf = async (id: string) =>
	(await WorkshopSubmissionModel.findById(id).lean())?.result;
const itemsNamed = (name: string) => StoreItemModel.countDocuments({ name });
const inbox = (user: SessionUser, type: string) =>
	NotificationModel.countDocuments({ recipientId: user.id, type });
const waitingFor = async (user: SessionUser) =>
	(
		await json<{ workshopReviews: number }>(
			await call("GET", "/api/admin/queues", { user })
		)
	).workshopReviews;

describe("what they read", () => {
	test("an item for a chest shows the quality it was sent in with", async () => {
		const { id, review } = await submitted();
		const chest = new mongoose.Types.ObjectId();
		await StoreItemModel.collection.insertOne({
			_id: chest,
			function: "Chest",
			name: "Chest",
			quality: "Legendary",
			retiredAt: null,
		});
		const quality = async () =>
			(await detail(review)).lines.find((l) => l.label === "Quality");
		expect(await quality()).toMatchObject({ before: null, value: "Rare" });
		await WorkshopPlacementModel.create({
			currency: "credits",
			destination: `chest:${chest}`,
			price: 10_000,
			submissionId: id,
		});
		expect(await quality()).toMatchObject({
			before: "Rare",
			value: "Legendary",
		});
	});
});

test("a name in two colours reads without its codes (#2002)", async () => {
	const { id, review } = await submitted();
	await WorkshopSubmissionModel.updateOne(
		{ _id: id },
		{ $set: { itemName: "Name Tag: The #4bdeffUnkillable" } }
	);
	const name = (await detail(review)).lines.find((l) => l.label === "Name");
	expect(name?.value).toBe("Name Tag: The Unkillable");
});

describe("the vote", () => {
	test("one vote is not enough, two put the item in the shop", async () => {
		const before = await waitingFor(staff.mod);
		const { id, name, review } = await submitted();
		expect(await waitingFor(staff.mod)).toBe(before + 1);
		expect(await inbox(staff.mod, "workshop-review.opened")).toBeGreaterThan(0);
		expect((await call("GET", REVIEWS, { user: player })).status).toBe(403);
		expect((await vote(review, player)).status).toBe(403);

		// Voters: mod, admin, root, mod2, mod3. 30% of 5 is 2.
		expect(await detail(review)).toMatchObject({
			accept: 0,
			blocked: null,
			canVote: true,
			edits: [],
			eligible: 5,
			required: 2,
			subjectHref: `/workshop/${id}`,
			subjectId: id,
		});
		expect((await vote(review, staff.mod)).status).toBe(200);
		expect(await waitingFor(staff.mod)).toBe(before);
		expect(await problem(await vote(review, staff.mod))).toEqual([
			409,
			"ALREADY_VOTED",
		]);
		expect(await resultOf(id)).toBe("pending");
		expect(await itemsNamed(name)).toBe(0);

		const last = await vote(review, staff.admin);
		expect(await json<WorkshopReviewDetail>(last)).toMatchObject({
			accept: 2,
			outcome: "accepted",
			status: "closed",
		});
		expect(await resultOf(id)).toBe("accepted");
		expect(await itemsNamed(name)).toBe(1);
		expect(await problem(await vote(review, mod2))).toEqual([
			409,
			"REVIEW_CLOSED",
		]);
	});

	test("two last votes at the same moment accept once", async () => {
		const { id, name, review } = await submitted();
		await vote(review, staff.mod);
		const answers = await Promise.all([
			vote(review, staff.admin),
			vote(review, mod2),
		]);
		expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
		expect(await itemsNamed(name)).toBe(1);
		const changes = await StoreItemChangeModel.countDocuments({
			submissionId: id,
		});
		expect(changes).toBe(1);
		expect((await detail(review)).votes).toHaveLength(2);
	});

	test("two against decline it, and the maker reads why", async () => {
		const { id, name, review } = await submitted();
		await vote(review, staff.mod, "decline");
		await vote(review, mod2);
		await vote(review, mod3, "decline");
		expect(await resultOf(id)).toBe("closed_mod");
		expect(await itemsNamed(name)).toBe(0);
		const told = await NotificationModel.findOne({
			message: { $regex: WHY },
			recipientId: player.id,
		}).lean();
		expect(told).not.toBeNull();
	});
});

describe("whoever made it", () => {
	test("has no say as a moderator, an admin or root", async () => {
		for (const maker of [staff.mod, staff.admin, staff.root]) {
			// biome-ignore lint/performance/noAwaitInLoops: one maker after another
			const { id, review } = await submitted(maker);
			expect(await detail(review, maker)).toMatchObject({
				canDecide: false,
				canVote: false,
				eligible: 4,
				mine: true,
			});
			expect(await problem(await vote(review, maker))).toEqual([
				403,
				"OWN_SUBMISSION",
			]);
			expect((await vote(review, maker, "decline")).status).toBe(403);
			expect(await resultOf(id)).toBe("pending");
		}
	});

	test("root does not decide their own, also when it is overdue", async () => {
		const { review } = await submitted(staff.root);
		await WorkshopReviewModel.updateOne(
			{ _id: review },
			{ dueAt: new Date(0) }
		);
		expect((await detail(review, staff.root)).canDecide).toBe(false);
		expect(await problem(await decide(review, staff.root))).toEqual([
			403,
			"OWN_SUBMISSION",
		]);
	});
});

const onSubmission = (path: string, user: SessionUser, reason = WHY) =>
	call("POST", `/api/workshop/submissions/${path}`, { body: { reason }, user });
const staffMay = async (id: string) =>
	(
		await json<{ permissions: { canClose: boolean; canReview: boolean } }>(
			await call("GET", `/api/workshop/submissions/${id}?view=0`, {
				user: mod2,
			})
		)
	).permissions;

test("a removed submission gets no new vote and no take-down (#5927)", async () => {
	const { id } = await submitted();
	const set = (values: object) =>
		WorkshopSubmissionModel.updateOne({ _id: id }, { $set: values });
	await WorkshopReviewModel.deleteMany({ subjectId: id });
	await set({ result: "closed_mod" });
	expect((await staffMay(id)).canReview).toBe(true);
	await set({ deleted: true });
	expect((await staffMay(id)).canReview).toBe(false);
	expect(await problem(await onSubmission(`${id}/review`, mod2))).toEqual([
		409,
		"SUBMISSION_REMOVED",
	]);
	expect(await WorkshopReviewModel.countDocuments({ subjectId: id })).toBe(0);
	expect(await resultOf(id)).toBe("closed_mod");

	await set({ result: "accepted" });
	expect((await staffMay(id)).canClose).toBe(false);
	expect((await onSubmission(`${id}/close`, mod2)).status).toBe(409);
});

test("a second take-down keeps the first reason and message (#5928)", async () => {
	const { id, review } = await submitted();
	await vote(review, staff.mod);
	await vote(review, staff.admin);
	expect(await resultOf(id)).toBe("accepted");
	const before = await inbox(player, "workshop.closed");
	expect((await onSubmission(`${id}/close`, mod2, "Stolen")).status).toBe(200);
	expect(
		await problem(await onSubmission(`${id}/close`, mod3, "Too big"))
	).toEqual([409, "NOT_ACCEPTED"]);
	expect(await WorkshopSubmissionModel.findById(id).lean()).toMatchObject({
		remarks: "Stolen",
		result: "closed_mod",
	});
	expect(await inbox(player, "workshop.closed")).toBe(before + 1);
});

test("other values clear the votes and say so", async () => {
	const { id, name, review } = await submitted();
	await vote(review, staff.mod);
	const items = "/api/inventory/admin/items/from-submission";
	const { values } = await json<{ values: object }>(
		await call("POST", `${items}/${id}`, { user: staff.root })
	);
	const set = await call("PUT", `${items}/${id}`, {
		body: { ...values, price: 900, reason: "It is worth more" },
		user: staff.root,
	});
	expect(set.status).toBe(200);
	const now = await detail(review);
	expect(now).toMatchObject({
		accept: 0,
		proposedBy: { id: staff.root.id },
		revision: 2,
		votes: [],
	});
	expect(now.changeNote).toBeString();
	expect(await inbox(staff.mod, "workshop-review.changed")).toBe(1);
	// A vote on what they read before does not count for the new values.
	expect(await problem(await vote(review, staff.admin))).toEqual([
		409,
		"REVIEW_CHANGED",
	]);
	await vote(review, staff.mod, "accept", 2);
	await vote(review, staff.admin, "accept", 2);
	expect((await StoreItemModel.findOne({ name }).lean())?.price).toBe(900);
});

test("a reminder once after two days; root decides after seven", async () => {
	const { id, review } = await submitted();
	await vote(review, staff.mod);
	expect(await problem(await decide(review, staff.root))).toEqual([
		409,
		"REVIEW_NOT_DUE",
	]);
	const reminders = (user: SessionUser) =>
		NotificationModel.countDocuments({
			message: { $regex: `Vote Tag ${seq}\\b` },
			recipientId: user.id,
			type: "workshop-review.reminder",
		});
	const now = Date.now();
	await sweepWorkshopReviews(new Date(now + 49 * HOUR));
	await sweepWorkshopReviews(new Date(now + 50 * HOUR));
	expect(await reminders(staff.admin)).toBe(1);
	expect(await reminders(staff.mod)).toBe(0);

	await WorkshopReviewModel.updateOne(
		{ _id: review },
		{ dueAt: new Date(now - DAY) }
	);
	expect((await decide(review, staff.admin)).status).toBe(403);
	expect(
		await json<WorkshopReviewDetail>(await decide(review, staff.root))
	).toMatchObject({ outcome: "accepted", override: true });
	expect(await resultOf(id)).toBe("accepted");
});

test("only root changes how many votes it takes", async () => {
	const save = (user: SessionUser) =>
		call("PUT", `${REVIEWS}/settings`, {
			body: { minimum: 3, percent: 30, reason: "More eyes on it" },
			user,
		});
	expect((await save(staff.admin)).status).toBe(403);
	expect((await save(staff.root)).status).toBe(200);
	const { review } = await submitted();
	expect((await detail(review)).required).toBe(3);
});

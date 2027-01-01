// A Workshop item without a file, so the `workshop-publish` job only does the
// shop: on sale at once, out of it when staff take it down (#6577), and back
// with what changed meanwhile when the staff vote accepts it again (#6579).
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";

import type { WorkshopPublishView } from "@hype/contracts/workshop-publish";
import type { WorkshopReviewDetail } from "@hype/contracts/workshop-reviews";

import {
	type Cast,
	call,
	db,
	ITEMS,
	setUpCast,
	tearDown,
} from "../../testing/staff-items-harness";
import { settleByVote } from "../../testing/staff-vote";

// After the harness has set the test environment.
const { runWorkshopPublishes } = await import(
	"../../services/workshop/publish/run"
);
const { REVIEW_KINDS } = await import("../../services/workshop-reviews/kinds");
const { findOpenReviewOf } = await import(
	"../../services/workshop-reviews/store"
);

const PRICE = 12_300;
const GOLD = "E7B53B";

let cast: Cast;

const runJob = () =>
	runWorkshopPublishes({
		alert: () => Promise.resolve(),
		log: () => undefined,
		signal: new AbortController().signal,
	});

beforeAll(async () => {
	cast = await setUpCast();
	await db.WorkshopPublishModel.init();
}, 120_000);

beforeEach(() => db.WorkshopPublishModel.deleteMany({}));

afterAll(tearDown);

const itemOf = (id: string | null) => db.StoreItemModel.findById(id).lean();

const post = (path: string, body: unknown = {}) =>
	call("POST", `/api/workshop/submissions/${path}`, { body, user: cast.mod });

/** A Name Tag that was accepted, and the job that had nothing to publish. */
async function soldTag(): Promise<{ id: string; itemId: string }> {
	const doc = await db.WorkshopSubmissionModel.create({
		itemDescription: "A plain one.",
		itemFunction: GOLD,
		itemName: "Name Tag: Plain",
		itemPrice: PRICE,
		itemRarity: "Rare",
		itemType: "Name Tag",
		result: "pending",
		steamId: cast.member.steamId,
		title: "Plain",
		type: "Item",
		userId: cast.member.id,
	});
	const id = String(doc._id);
	const { itemId } = await settleByVote(id);
	expect((await itemOf(itemId))?.price).toBe(PRICE);
	await runJob();
	return { id, itemId: String(itemId) };
}

async function takeDown(id: string, itemId: string): Promise<void> {
	expect((await post(`${id}/close`, { reason: "Not ours" })).status).toBe(200);
	await runJob();
	expect((await itemOf(itemId))?.retiredAt).toBeTruthy();
}

const voteAgain = async (id: string) =>
	expect((await post(`${id}/review`)).status).toBe(200);

/** What its voters read: each line that shows a change. */
async function changesShown(id: string) {
	const review = await findOpenReviewOf(id);
	if (!review) {
		throw new Error("No open staff vote");
	}
	const { blocked, lines }: Pick<WorkshopReviewDetail, "blocked" | "lines"> =
		await REVIEW_KINDS.submission.describe(review);
	expect(blocked).toBeNull();
	return lines.filter(({ before }) => before !== null);
}

/** It is for sale again, and still the only item made from it. */
async function acceptedAgain(id: string, itemId: string) {
	expect((await settleByVote(id)).itemId).toBe(itemId);
	await runJob();
	expect(
		await db.StoreItemChangeModel.countDocuments({ submissionId: id })
	).toBe(1);
	const item = await itemOf(itemId);
	expect(item?.retiredAt ?? null).toBeNull();
	return item;
}

test("an item without a file is on sale at once", async () => {
	const { id } = await soldTag();
	const res = await call("GET", `/api/workshop/submissions/${id}/publish`, {
		user: cast.mod,
	});
	const { steps } = (await res.json()) as WorkshopPublishView;
	expect(
		Object.fromEntries(steps.map((step) => [step.id, step.state]))
	).toEqual({
		check: "skipped",
		fastdl: "skipped",
		launcher: "skipped",
		servers: "skipped",
		shop: "done",
	});
});

test("an item from before the publishing leaves the shop too (#6577)", async () => {
	const { id, itemId } = await soldTag();
	await db.WorkshopPublishModel.deleteMany({});
	await takeDown(id, itemId);
	await voteAgain(id);
	await acceptedAgain(id, itemId);
});

test("it gets its creator's edits, and keeps staff's price (#6579)", async () => {
	const { id, itemId } = await soldTag();
	await db.StoreItemModel.updateOne(
		{ _id: itemId },
		{ $set: { price: PRICE * 2 } }
	);
	await takeDown(id, itemId);
	await db.WorkshopSubmissionModel.updateOne(
		{ _id: id },
		{ $set: { itemDescription: "Much better.", itemName: "Name Tag: Two" } }
	);
	await db.WorkshopChangelogModel.create({
		title: "Better",
		userId: cast.member.id,
		workshopId: id,
	});
	await voteAgain(id);
	expect(await changesShown(id)).toContainEqual({
		before: "Name Tag: Plain",
		label: "Name",
		value: "Name Tag: Two",
	});
	expect(await acceptedAgain(id, itemId)).toMatchObject({
		description: "Much better.",
		name: "Name Tag: Two",
		price: PRICE * 2,
	});
});

test("without an edit it keeps what staff made of it (#6579)", async () => {
	const { id, itemId } = await soldTag();
	await db.StoreItemModel.updateOne(
		{ _id: itemId },
		{ $set: { description: "By staff." } }
	);
	await takeDown(id, itemId);
	await voteAgain(id);
	expect(await changesShown(id)).toEqual([]);
	expect(await acceptedAgain(id, itemId)).toMatchObject({
		description: "By staff.",
		price: PRICE,
	});
});

test("it gets the values staff voted on (#6579)", async () => {
	const { id, itemId } = await soldTag();
	await takeDown(id, itemId);
	await voteAgain(id);
	const res = await call("PUT", `${ITEMS}/from-submission/${id}`, {
		body: {
			function: GOLD,
			name: "Name Tag: Staff",
			price: PRICE * 3,
			quality: "Rare",
			reason: "from the workshop",
			type: "Name Tag",
		},
		user: cast.root,
	});
	expect(res.status).toBe(200);
	expect(await acceptedAgain(id, itemId)).toMatchObject({
		description: "A plain one.",
		name: "Name Tag: Staff",
		price: PRICE * 3,
	});
});

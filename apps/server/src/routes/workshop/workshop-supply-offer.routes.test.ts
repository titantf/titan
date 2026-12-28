// An accepted Workshop item that goes to the Supply Store has its own offer
// there: the offer ends when the submission is taken out again, and is back
// when it is accepted again (#4389). A Name Tag has no game file, so no
// bucket is needed here; items with one: ./workshop-publish.routes.test.ts.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	type Cast,
	call,
	db,
	setUpCast,
	tearDown,
} from "../../testing/staff-items-harness";
import { settleByVote } from "../../testing/staff-vote";

// After the harness has set the test environment.
const { runWorkshopPublishes } = await import(
	"../../services/workshop/publish/run"
);

let cast: Cast;
let seq = 0;

const runJob = () =>
	runWorkshopPublishes({
		alert: () => Promise.resolve(),
		log: () => undefined,
		signal: new AbortController().signal,
	});

/** A pending Name Tag that goes to the Supply Store for 20 gems. */
async function supplySubmission(): Promise<string> {
	seq += 1;
	const doc = await db.WorkshopSubmissionModel.create({
		itemFunction: `E7B53${seq}`,
		itemName: `Name Tag: Supply ${seq}`,
		itemPrice: 12_300,
		itemRarity: "Rare",
		itemType: "Name Tag",
		result: "pending",
		steamId: cast.member.steamId,
		title: `Supply ${seq}`,
		type: "Item",
		userId: cast.member.id,
	});
	await db.WorkshopPlacementModel.create({
		currency: "gems",
		destination: "supply",
		price: 20,
		submissionId: doc._id,
	});
	return String(doc._id);
}

async function accept(id: string): Promise<string> {
	const { itemId } = await settleByVote(id);
	await runJob();
	return String(itemId);
}

/** Accepted, published and on offer. */
async function onOffer() {
	const id = await supplySubmission();
	return { id, itemId: await accept(id) };
}

const post = (path: string, body: unknown = {}) =>
	call("POST", `/api/workshop/submissions/${path}`, { body, user: cast.mod });

async function takeOut(id: string): Promise<void> {
	expect((await post(`${id}/close`, { reason: "Not ours" })).status).toBe(200);
	await runJob();
}

async function acceptAgain(id: string): Promise<void> {
	expect((await post(`${id}/review`)).status).toBe(200);
	await accept(id);
}

const itemOf = (id: string) => db.StoreItemModel.findById(id).lean();
const offersOf = (itemId: string) =>
	db.SupplyOfferModel.find({ "items.itemId": itemId }).sort({ _id: 1 }).lean();

beforeAll(async () => {
	cast = await setUpCast();
	await db.WorkshopPublishModel.init();
}, 120_000);

afterAll(tearDown);

describe("the Supply Store offer of a Workshop item (#4389)", () => {
	test("it ends with the removal, and is back with a new accept", async () => {
		const { id, itemId } = await onOffer();
		const [offer] = await offersOf(itemId);
		expect(offer).toMatchObject({ currency: "gems", endsAt: null, price: 20 });
		// An offer staff made with the item is theirs.
		await db.SupplyOfferModel.create({
			currency: "credits",
			items: [{ itemId, quantity: 2 }],
			price: 500,
			title: "Two of them",
		});

		await takeOut(id);
		const [ended, staffs] = await offersOf(itemId);
		expect(ended?.endsAt).toBeInstanceOf(Date);
		expect(ended?.endsAt?.getTime()).toBeLessThanOrEqual(Date.now());
		expect(staffs?.endsAt).toBeNull();
		expect((await itemOf(itemId))?.retiredAt).toBeTruthy();

		await acceptAgain(id);
		const offers = await offersOf(itemId);
		expect(offers).toHaveLength(2);
		expect(offers[0]?.endsAt).toBeNull();
		expect((await itemOf(itemId))?.retiredAt ?? null).toBeNull();
	});

	test("one that staff ended before the removal stays ended", async () => {
		const { id, itemId } = await onOffer();
		const endsAt = new Date(Date.now() - 60_000);
		await db.SupplyOfferModel.updateOne(
			{ "items.itemId": itemId },
			{ $set: { endsAt } }
		);
		await takeOut(id);
		await acceptAgain(id);
		const [offer] = await offersOf(itemId);
		expect(offer?.endsAt).toEqual(endsAt);
	});
});

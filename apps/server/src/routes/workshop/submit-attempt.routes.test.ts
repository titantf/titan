// HTTP tests of one attempt to submit one design (#1721): it is saved once,
// whatever its Idempotency-Key and text, and a second submission of it is
// told which submission the first one made.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import { clearTestDatabase } from "../../testing/db";
import {
	call,
	db,
	designed,
	formEdit,
	makeUser,
	submitDesign,
	type TestUser,
	tone,
	upload,
} from "../../testing/workshop-designer";

const { mongoose, WorkshopPlacementModel, WorkshopSubmissionModel } = db;

beforeAll(async () => {
	await mongoose.connection.asPromise();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

const dye = (extra: Record<string, unknown> = {}) =>
	designed({ dyeBlu: "5885a2", dyeRed: "b8383b", kind: "name-dye" }, extra);

const countOf = (user: TestUser) =>
	WorkshopSubmissionModel.countDocuments({ userId: user.id });

/** `error.details.id` of a refusal. */
const refusedId = (body: unknown) =>
	(body as { error?: { details?: { id?: string } } }).error?.details?.id;

test("the same attempt again: 409 with the first submission's id", async () => {
	const author = await makeUser();
	const attemptId = randomUUID();
	const first = await submitDesign(author, dye({ attemptId }));
	expect(first.status).toBe(201);

	// `submitDesign` sends a fresh Idempotency-Key, as a corrected title does.
	const again = await submitDesign(
		author,
		dye({ attemptId, title: "A better title" })
	);
	expect([again.status, again.code]).toEqual([409, "ALREADY_SUBMITTED"]);
	expect(refusedId(again.body)).toBe(first.body.id);
	expect(await countOf(author)).toBe(1);
});

test("a sound's attempt again: 409, not 'upload not available'", async () => {
	const author = await makeUser();
	const attemptId = randomUUID();
	const sound = await upload(author, tone(1, 512));
	const body = designed(
		{ kind: "battle-call", uploadId: sound.body.id },
		{ attemptId }
	);
	const first = await submitDesign(author, body);
	expect(first.status).toBe(201);
	const again = await submitDesign(author, body);
	expect([again.status, again.code]).toEqual([409, "ALREADY_SUBMITTED"]);
	expect(refusedId(again.body)).toBe(first.body.id);
});

test("sent several times at once: one submission", async () => {
	const author = await makeUser();
	const attemptId = randomUUID();
	const answers = await Promise.all(
		Array.from({ length: 4 }, (_, i) =>
			submitDesign(author, dye({ attemptId, title: `Try ${i}` }))
		)
	);
	const [made] = answers.filter((answer) => answer.status === 201);
	expect(answers.map((answer) => answer.status).sort()).toEqual([
		201, 409, 409, 409,
	]);
	for (const answer of answers) {
		if (answer !== made) {
			expect(refusedId(answer.body)).toBe(made?.body.id);
		}
	}
	expect(await countOf(author)).toBe(1);
});

test("another attempt, or no attempt id, submits again", async () => {
	const author = await makeUser();
	const attemptId = randomUUID();
	for (const extra of [{ attemptId }, { attemptId: randomUUID() }, {}, {}]) {
		// biome-ignore lint/performance/noAwaitInLoops: one submission at a time
		expect((await submitDesign(author, dye(extra))).status).toBe(201);
	}
	expect(await countOf(author)).toBe(4);

	// An attempt id is the player's own: someone else's never collides.
	const other = await makeUser();
	expect((await submitDesign(other, dye({ attemptId }))).status).toBe(201);
});

test("a refused attempt saves nothing and may be sent again", async () => {
	const author = await makeUser("user", 5);
	const attemptId = randomUUID();
	const poor = await submitDesign(author, dye({ attemptId }));
	expect([poor.status, poor.code]).toEqual([403, "NOT_ENOUGH_GEMS"]);
	await db.ProfileModel.updateOne({ userId: author.id }, { gems: 20 });
	expect((await submitDesign(author, dye({ attemptId }))).status).toBe(201);
});

test("the pick of where it goes is saved with the submission", async () => {
	const author = await makeUser();
	const created = await submitDesign(
		author,
		dye({
			attemptId: randomUUID(),
			placement: { currency: "credits", destination: "shop", price: 1200 },
		})
	);
	expect(created.status).toBe(201);
	const placed = await WorkshopPlacementModel.findOne({
		submissionId: created.body.id,
	}).lean();
	expect(placed).toMatchObject({
		currency: "credits",
		destination: "shop",
		price: 1200,
	});
	expect(String(placed?.updatedById)).toBe(author.id);
});

test("the price of an item is the one of its pick, also after an edit", async () => {
	const author = await makeUser();
	const created = await submitDesign(
		author,
		dye({
			itemPrice: 1200,
			placement: { currency: "credits", destination: "shop", price: 1200 },
		})
	);
	const { id } = created.body;
	const priceNow = async () =>
		(await WorkshopSubmissionModel.findById(id).lean())?.itemPrice;
	const pick = (placement: Record<string, unknown>) =>
		call("PUT", `/submissions/${id}/placement`, author, placement);

	const edited = await call(
		"PATCH",
		`/submissions/${id}`,
		author,
		formEdit({ itemPrice: 5 })
	);
	expect(edited.status).toBe(200);
	expect(await priceNow()).toBe(1200);

	const cheaper = { currency: "credits", destination: "shop", price: 900 };
	expect((await pick(cheaper)).status).toBe(200);
	expect(await priceNow()).toBe(900);

	const forGems = { currency: "gems", destination: "supply", price: 50 };
	expect((await pick(forGems)).status).toBe(200);
	expect(await priceNow()).toBe(0);
});

test("an attempt id that is not a UUID: 400", async () => {
	const author = await makeUser();
	const res = await submitDesign(author, dye({ attemptId: "again" }));
	expect([res.status, res.code]).toEqual([400, "VALIDATION_ERROR"]);
});

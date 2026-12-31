// bun test apps/server/src/services/workshop/placement-race.test.ts
// The creator changes the price while the deciding staff vote is saved
// (#6076): the pick is refused, the item keeps what staff decided on.
// Two people with the pick open (#6151): the later save does not undo the other.
import { beforeEach, expect, test } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";
import { DEFAULT_DESTINATION } from "@hype/contracts/workshop-destinations";
import {
	mongoose,
	WorkshopPlacementModel,
	WorkshopSubmissionModel,
} from "@hype/db";

import {
	clearCollections,
	codeOf,
	makeUser,
	setupTestDb,
} from "../casino/test-helpers";
import { setPlacement } from "./destinations";
import { player } from "./vote-bet.fixtures";

setupTestDb("placement-race");
beforeEach(clearCollections);

const pick = (price: number) => ({
	currency: "credits" as const,
	destination: DEFAULT_DESTINATION,
	price,
});

test("a price sent while staff accept the item does not land after it", async () => {
	const ann = await makeUser();
	const { _id } = await WorkshopSubmissionModel.create({
		itemPrice: 100,
		result: "pending",
		title: "Quokka",
		type: "Item",
		userId: ann.userId,
	});
	const id = String(_id);
	await setPlacement(player(ann), id, pick(150));

	const session = await mongoose.startSession();
	try {
		session.startTransaction();
		await WorkshopSubmissionModel.updateOne(
			{ _id },
			{ $set: { result: "accepted" } },
			{ session }
		);
		const code = codeOf(setPlacement(player(ann), id, pick(999)));
		await Promise.race([code, sleep(300)]);
		await session.commitTransaction();
		expect(await code).toBe("SUBMISSION_CHANGED");
	} finally {
		await session.endSession();
	}
	const stored = await WorkshopSubmissionModel.findById(_id).lean();
	expect(stored).toMatchObject({ itemPrice: 150, result: "accepted" });
	const placement = await WorkshopPlacementModel.findOne({
		submissionId: _id,
	}).lean();
	expect(placement?.price).toBe(150);
});

test("a pick made while the form was open is not undone by it", async () => {
	const ann = await makeUser();
	const { _id } = await WorkshopSubmissionModel.create({
		itemPrice: 100,
		result: "pending",
		title: "Quokka",
		type: "Item",
		userId: ann.userId,
	});
	const id = String(_id);
	const save = (price: number, seen?: number) =>
		setPlacement(player(ann), id, {
			...pick(price),
			...(seen === undefined ? {} : { seen: pick(seen) }),
		});
	const stored = async () => {
		const [item, placement] = await Promise.all([
			WorkshopSubmissionModel.findById(_id).lean(),
			WorkshopPlacementModel.findOne({ submissionId: _id }).lean(),
		]);
		return [item?.itemPrice, placement?.price];
	};

	// Never picked: the form began with the item's own price.
	expect((await save(150, 100)).price).toBe(150);
	// A second form, opened before that.
	expect(await codeOf(save(120, 100))).toBe("PLACEMENT_CHANGED");
	expect(await stored()).toEqual([150, 150]);
	// The same save again, after a lost answer.
	expect((await save(150, 100)).price).toBe(150);
	// Opened again: it saves. An older page sends no `seen`.
	expect((await save(120, 150)).price).toBe(120);
	expect((await save(90)).price).toBe(90);
	expect(await stored()).toEqual([90, 90]);
});

// The listed Saxton Hale Egg gets the MvM text of #288 once; a text staff wrote stays.
import { expect, test } from "bun:test";

import { StoreItemModel } from "@hype/db";

import { makeItem, setupInventoryDatabase } from "./inventory.fixtures";
import {
	fixSaxtonEggText,
	OLD_SAXTON_EGG_MVM_TEXT,
	OLD_SAXTON_EGG_TEXT,
} from "./saxton-egg-text";
import { SAXTON_HALE_EGG } from "./summon-items";

setupInventoryDatabase();

const description = async (id: unknown) =>
	(await StoreItemModel.findById(id, { description: 1 }).lean())?.description;

test("the listed Saxton Hale Egg gets the new text once; a staff edit stays", async () => {
	const base = { function: SAXTON_HALE_EGG.function, type: "Consumable" };
	const old = await makeItem({ ...base, description: OLD_SAXTON_EGG_TEXT });
	const older = await makeItem({
		...base,
		description: OLD_SAXTON_EGG_MVM_TEXT,
		quality: "Mythic",
	});
	const edited = await makeItem({
		...base,
		description: "Staff text.",
		quality: "Titanium",
	});
	expect(await fixSaxtonEggText()).toBe(2);
	expect(await description(old._id)).toBe(SAXTON_HALE_EGG.description);
	expect(await description(older._id)).toBe(SAXTON_HALE_EGG.description);
	expect(await description(edited._id)).toBe("Staff text.");
	expect(await fixSaxtonEggText()).toBe(0);
});

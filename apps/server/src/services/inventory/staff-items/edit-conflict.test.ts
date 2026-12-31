// Which writes to an item are refused because the item changed meanwhile.
import { expect, test } from "bun:test";
import type { StaffItemFieldChange } from "@hype/contracts/staff-item-registry";

import { assertSeen, assertStillLast, unseenChanges } from "./edit-conflict";

const price: StaffItemFieldChange = { after: 600, before: 700, field: "price" };

const thrownBy = (run: () => void): unknown => {
	try {
		run();
	} catch (error) {
		return error;
	}
	return null;
};

test("a value the editor showed may be replaced", () => {
	expect(unseenChanges([price], { price: 700 })).toEqual([]);
	// Not named by the request (an older page of the site): not checked.
	expect(unseenChanges([price], { sale: 0.5 })).toEqual([]);
});

test("a legacy description with written line breaks is the same text", () => {
	const change: StaffItemFieldChange = {
		after: "New",
		before: String.raw`One\nTwo`,
		field: "description",
	};
	expect(unseenChanges([change], { description: "One\nTwo" })).toEqual([]);
	expect(unseenChanges([change], { description: "One" })).toEqual([change]);
});

test("an unseen value is refused, with what the item holds now", () => {
	const error = thrownBy(() => assertSeen([price], { price: 500 }));
	expect(error).toMatchObject({
		code: "ITEM_CHANGED",
		details: { stored: { price: 700 } },
		status: 409,
	});
	expect((error as Error).message).toContain("Price is now 7.00");
});

test("an edit that is no longer the last one is not undone", () => {
	expect(
		thrownBy(() => assertStillLast([price], { price: 500 }))
	).toMatchObject({ code: "CHANGED_SINCE", details: { fields: ["price"] } });
	expect(thrownBy(() => assertStillLast([price], { price: 700 }))).toBeNull();
});

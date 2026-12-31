/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { type AppealEdit, editsOf } from "./ban-appeal-edit";

const OPENED: AppealEdit = {
	message: "Please check the demo of that match.",
	status: "reviewing",
};

describe("editsOf", () => {
	test("a changed text goes without the status, which would reopen a decided appeal (#6196)", () => {
		expect(
			editsOf(OPENED, { ...OPENED, message: "Please check the demo. " }, true)
		).toEqual({ message: "Please check the demo." });
	});

	test("nothing changed is nothing to send", () => {
		expect(editsOf(OPENED, { ...OPENED }, true)).toEqual({});
		expect(editsOf(OPENED, { ...OPENED }, false)).toEqual({});
	});

	test("a new status is sent; a player's own words never are", () => {
		expect(
			editsOf(OPENED, { message: "Other words here.", status: "new" }, false)
		).toEqual({ status: "new" });
	});
});

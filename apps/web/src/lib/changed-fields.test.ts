/// <reference types="bun" />

import { expect, test } from "bun:test";

import { changedFields } from "./changed-fields";

test("only the fields that differ are left, lists compared by content", () => {
	const before = { items: [{ id: "a" }], name: "Pack", on: true, price: 5 };
	expect(changedFields({ ...before, items: [{ id: "a" }] }, before)).toEqual(
		{}
	);
	expect(
		changedFields({ ...before, items: [{ id: "b" }], on: false }, before)
	).toEqual({ items: [{ id: "b" }], on: false });
});

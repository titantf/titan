/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { AdminBundle } from "@hype/contracts/shop-bundles";

import {
	bundleEditOf,
	bundleInputOf,
	draftFullPrice,
	draftOf,
	draftProblems,
	fieldsOf,
} from "./bundle-draft";

const BUNDLE: AdminBundle = {
	active: true,
	description: "Two keys and a hat.",
	fullPrice: 700,
	id: "0123456789abcdef01234567",
	items: [
		{
			id: "0123456789abcdef01234568",
			image: "",
			name: "Key",
			price: 200,
			quality: "Unique",
			quantity: 2,
			type: "Tool",
		},
		{
			id: "0123456789abcdef01234569",
			image: "",
			name: "Hat",
			price: 300,
			quality: "Unique",
			quantity: 1,
			type: "Hat",
		},
	],
	name: "Starter set",
	price: 550,
	problem: null,
	slug: "starter-set",
	theme: null,
};

describe("the staff form of a bundle (#314)", () => {
	test("a saved bundle goes through the form unchanged", () => {
		const draft = draftOf(BUNDLE);
		expect(draft.price).toBe("5.50");
		expect(draftFullPrice(draft)).toBe(700);
		expect(Object.values(draftProblems(draft))).toEqual([
			null,
			null,
			null,
			null,
		]);
		expect(bundleInputOf(draft)).toEqual({
			active: true,
			description: BUNDLE.description,
			items: BUNDLE.items.map(({ id, quantity }) => ({
				itemId: id,
				quantity,
			})),
			name: BUNDLE.name,
			price: 550,
		});
	});

	test("an edit sends only what was changed (#5052)", () => {
		const draft = draftOf(BUNDLE);
		const opened = fieldsOf(draft);
		expect(bundleEditOf(draft, opened)).toEqual({});
		expect(bundleEditOf({ ...draft, name: "Best set" }, opened)).toEqual({
			name: "Best set",
			seen: { name: BUNDLE.name },
		});
		expect(bundleEditOf({ ...draft, price: "x" }, opened)).toBeNull();
	});

	test("after a refusal the save starts from what is stored now (#5850)", () => {
		const draft = { ...draftOf(BUNDLE), name: "Best set", price: "6.00" };
		const opened = { ...fieldsOf(draftOf(BUNDLE)), price: 500 };
		expect(bundleEditOf(draft, opened)).toEqual({
			name: "Best set",
			price: 600,
			seen: { name: BUNDLE.name, price: 500 },
		});
	});

	test("an empty form names every field that is missing", () => {
		const draft = draftOf(null);
		const problems = draftProblems(draft);
		expect(problems.description).toBeNull();
		expect(problems.items).toContain("at least one item");
		expect(problems.name).not.toBeNull();
		expect(problems.price).not.toBeNull();
		expect(bundleInputOf(draft)).toBeNull();
	});

	test("a count of nothing, and too many copies, are refused", () => {
		const draft = draftOf(BUNDLE);
		const counted = (quantity: string) => ({
			...draft,
			items: draft.items.map((item) => ({ ...item, quantity })),
		});
		expect(draftProblems(counted("0")).items).not.toBeNull();
		expect(draftProblems(counted("two")).items).not.toBeNull();
		expect(draftProblems(counted("51")).items).toContain("at most");
		expect(draftProblems(counted("50")).items).toBeNull();
	});
});

/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	cleanColor,
	colorError,
	moved,
	nextPriority,
	toBody,
	toChanges,
	toDraft,
} from "./category-form";

const category = {
	color: "ff8800",
	description: "No description.",
	icon: "fa-comments",
	id: "a",
	legacyId: null,
	name: "Help",
	priority: 4,
	threadCount: 2,
};

describe("category form", () => {
	test("the draft drops the server's placeholder description", () => {
		expect(toDraft(category)).toEqual({
			color: "ff8800",
			description: "",
			icon: "fa-comments",
			name: "Help",
		});
		expect(toDraft({ ...category, description: "Ask here" }).description).toBe(
			"Ask here"
		);
		expect(toDraft()).toEqual({
			color: "",
			description: "",
			icon: "",
			name: "",
		});
	});

	test("colours: the hash is optional, anything else than hex is refused", () => {
		expect(cleanColor(" #3B82F6 ")).toBe("3B82F6");
		expect(colorError("#3b82f6")).toBeNull();
		expect(colorError("fff")).toBeNull();
		expect(colorError("")).toBeNull();
		expect(colorError("blue")).toBe("Use a hex colour such as 3b82f6.");
		expect(colorError("#12")).not.toBeNull();
	});

	test("the body trims, sends an empty colour and sets a priority only when given", () => {
		const draft = {
			color: "#00FF00",
			description: " Trades and offers ",
			icon: "",
			name: " Trading ",
		};
		expect(toBody(draft)).toEqual({
			color: "00FF00",
			description: "Trades and offers",
			icon: "",
			name: "Trading",
		});
		expect(toBody({ ...draft, color: " " }, 7)).toEqual({
			color: "",
			description: "Trades and offers",
			icon: "",
			name: "Trading",
			priority: 7,
		});
	});

	test("an edit sends only what was changed in the form", () => {
		const draft = { ...toDraft(category), name: "Help desk" };
		expect(toChanges(draft, category)).toEqual({ name: "Help desk" });
		expect(toChanges({ ...draft, color: "" }, category)).toEqual({
			color: "",
			name: "Help desk",
		});
	});

	test("a new category sorts after the others", () => {
		expect(nextPriority([])).toBe(0);
		expect(
			nextPriority([{ priority: 0 }, { priority: 9 }, { priority: 3 }])
		).toBe(10);
		expect(nextPriority([{ priority: -5 }])).toBe(0);
	});
});

describe("moved", () => {
	const ids = ["a", "b", "c"];

	test("one place up or down", () => {
		expect(moved(ids, 1, -1)).toEqual(["b", "a", "c"]);
		expect(moved(ids, 1, 1)).toEqual(["a", "c", "b"]);
	});

	test("the ends stay where they are, and the input is not changed", () => {
		expect(moved(ids, 0, -1)).toEqual(ids);
		expect(moved(ids, 2, 1)).toEqual(ids);
		expect(moved(ids, 5, 1)).toEqual(ids);
		expect(ids).toEqual(["a", "b", "c"]);
	});
});

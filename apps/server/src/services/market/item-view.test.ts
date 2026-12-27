/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { mongoose } from "@hype/db";

import { toItemView } from "./common";

const view = (description: string) =>
	toItemView({
		_id: new mongoose.Types.ObjectId(),
		description,
		name: "Name Tag: Typhoon",
	}).description;

describe("toItemView", () => {
	test("the old filler is no description (#2279)", () => {
		expect(view("No description.")).toBe("");
		expect(view("A tag for your name.")).toBe("A tag for your name.");
	});
});

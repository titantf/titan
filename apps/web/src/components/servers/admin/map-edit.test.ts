/// <reference types="bun" />

import { expect, test } from "bun:test";

import { mapEdit } from "./map-edit";

const opened = { map: "koth_old", thumbnailUrl: "https://example.com/old.png" };

test("an edit of a map sends only what was changed", () => {
	expect(mapEdit(opened, { ...opened, map: "koth_new" })).toEqual({
		map: "koth_new",
	});
	const thumbnailUrl = "https://example.com/new.png";
	expect(mapEdit(opened, { ...opened, thumbnailUrl })).toEqual({
		thumbnailUrl,
	});
	expect(mapEdit(opened, { map: "koth_new", thumbnailUrl })).toEqual({
		map: "koth_new",
		thumbnailUrl,
	});
});

test("a picture that is taken off is sent as empty", () => {
	expect(mapEdit(opened, { ...opened, thumbnailUrl: "" })).toEqual({
		thumbnailUrl: "",
	});
});

test("nothing changed is nothing to send", () => {
	expect(mapEdit(opened, { ...opened })).toBeNull();
});

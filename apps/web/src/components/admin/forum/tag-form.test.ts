/// <reference types="bun" />
// A row of the tag manager sends only what was changed in it, and the list is
// read past the copy the browser keeps.
import { afterEach, describe, expect, test } from "bun:test";

import { readTags, tagBody, tagChanges, toDraft } from "./tag-form";

const tag = {
	color: "ff8800",
	description: "No description.",
	id: "a",
	name: "Help",
	priority: 4,
};

const realFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = realFetch;
});

describe("tag manager", () => {
	test("a new name does not send the old priority", () => {
		expect(tagChanges({ ...toDraft(tag), name: "Help desk" }, tag)).toEqual({
			name: "Help desk",
		});
		expect(tagChanges(toDraft(tag), tag)).toEqual({});
	});

	test("a new tag sends every field", () => {
		expect(tagBody({ ...toDraft({}), color: "#FFF", name: "News" })).toEqual({
			color: "FFF",
			description: "",
			name: "News",
			priority: 0,
		});
	});

	test("the list is not read from the copy the browser keeps", async () => {
		const modes: unknown[] = [];
		globalThis.fetch = ((_url: string, init?: RequestInit) => {
			modes.push(init?.cache);
			return Promise.resolve(Response.json({ items: [] }));
		}) as unknown as typeof fetch;
		expect(await readTags()).toEqual({ items: [] });
		expect(modes).toEqual(["reload"]);
	});
});

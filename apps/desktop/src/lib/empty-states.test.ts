/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { contentHeroCopy, NO_PACKS, serversEmptyText } from "./empty-states";

const SENTENCE = /^No content packs yet\. .+\.$/u;

const loaded = {
	hasData: true,
	offline: false,
	packs: 2,
	running: false,
	tf2Found: true,
	toGet: 0,
	updates: 0,
};

describe("contentHeroCopy", () => {
	test("zero packs from the server: no packs yet, not 'ready to play'", () => {
		const copy = contentHeroCopy({ ...loaded, packs: 0 });
		expect(copy.headline).toBe("No packs yet");
		expect(copy.blurb).not.toContain("installed");
	});

	test("zero packs while offline: says the list is missing", () => {
		const copy = contentHeroCopy({ ...loaded, offline: true, packs: 0 });
		expect(copy.headline).toBe("No pack list");
		expect(copy.blurb).toContain("can't be reached");
	});

	test("TF2 missing still comes first", () => {
		expect(
			contentHeroCopy({ ...loaded, packs: 0, tf2Found: false }).headline
		).toBe("Find TF2 first");
	});

	test("packs to get and everything installed are unchanged", () => {
		expect(contentHeroCopy({ ...loaded, toGet: 2, updates: 2 }).headline).toBe(
			"2 updates ready"
		);
		expect(contentHeroCopy({ ...loaded, toGet: 1 }).headline).toBe(
			"1 pack to get"
		);
		expect(contentHeroCopy(loaded).headline).toBe("Ready to play");
		expect(contentHeroCopy({ ...loaded, hasData: false }).headline).toBe(
			"Checking packs"
		);
	});

	test("the empty list text is a sentence", () => {
		expect(NO_PACKS).toMatch(SENTENCE);
	});
});

describe("serversEmptyText", () => {
	test("no servers at all", () => {
		expect(serversEmptyText({ region: "all", total: 0 })).toBe(
			"No servers are online right now."
		);
	});

	test("servers exist but none match the search", () => {
		expect(serversEmptyText({ region: "all", total: 3 })).toBe(
			"No servers match your search."
		);
	});

	test("favorites keeps its hint", () => {
		expect(serversEmptyText({ region: "favorites", total: 0 })).toContain(
			"Star a server"
		);
	});
});

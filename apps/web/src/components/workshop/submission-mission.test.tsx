/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { AcceptedNote, MissionNote } from "./submission-mission";

test("an accepted one says what can still change", () => {
	const html = renderToStaticMarkup(<AcceptedNote />);
	expect(html).toContain("Staff accepted this one");
	expect(html).toContain("title, thumbnail, description, tags and screenshots");
});

describe("MissionNote", () => {
	test("sends the maker to the Mission Maker for a new version", () => {
		const html = renderToStaticMarkup(<MissionNote slug="decoy-night" />);
		expect(html).toContain("send in a new version");
		expect(html).toContain("decoy-night");
	});

	test("a mission of the old site has no page to send them to", () => {
		const html = renderToStaticMarkup(<MissionNote slug={null} />);
		expect(html).toContain("files stay as they are");
		expect(html).not.toContain("<a ");
	});
});

import { describe, expect, test } from "bun:test";

import { videoFacades } from "./video-facade";

const PLAYER =
	'<iframe src="https://www.youtube-nocookie.com/embed/pamgs-9cxQ0" allowfullscreen="true" loading="lazy"></iframe>';

describe("videoFacades", () => {
	test("swaps a YouTube player for its still", () => {
		const out = videoFacades(`<div class="embed">${PLAYER}</div>`);
		expect(out).not.toContain("<iframe");
		expect(out).toContain('class="video-facade"');
		expect(out).toContain(
			'data-youtube-src="https://www.youtube-nocookie.com/embed/pamgs-9cxQ0"'
		);
		expect(out).toContain("i.ytimg.com/vi/pamgs-9cxQ0/");
		expect(out.startsWith('<div class="embed"><button')).toBe(true);
	});

	test("leaves other frames and plain HTML alone", () => {
		const other = '<iframe src="https://example.com/embed/x"></iframe>';
		expect(videoFacades(other)).toBe(other);
		expect(videoFacades("<p>hi</p>")).toBe("<p>hi</p>");
	});

	test("swaps every player", () => {
		const out = videoFacades(`${PLAYER}<p>and</p>${PLAYER}`);
		expect(out.match(/video-facade/g)?.length).toBe(2);
	});
});

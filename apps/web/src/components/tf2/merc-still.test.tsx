/// <reference types="bun" />

// The picture a merc shows in low performance mode: his class, and the still
// of his hat's Unusual effect over his head (#2589).

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { MercStill } from "./merc-still";

/** React puts a preload link for the picture in front of the markup. */
const PRELOAD = /<link rel="preload"[^>]*>/g;

describe("merc still", () => {
	test("shows the effect over the head, after the merc", () => {
		const html = renderToStaticMarkup(
			<MercStill cls="soldier" effect={13} label="Soldier" team="blu" />
		);
		const merc = html.indexOf('src="/art/classes/soldier-blu.webp"');
		const effect = html.indexOf('src="/art/unusual/13.webp"');
		expect(merc).toBeGreaterThan(-1);
		expect(effect).toBeGreaterThan(merc);
	});

	test("is the class alone without an effect", () => {
		const html = renderToStaticMarkup(
			<MercStill className="absolute inset-0" cls="spy" />
		);
		expect(html.replace(PRELOAD, "").startsWith("<img")).toBe(true);
		expect(html).toContain("absolute inset-0");
		expect(html).not.toContain("/art/unusual/");
	});
});

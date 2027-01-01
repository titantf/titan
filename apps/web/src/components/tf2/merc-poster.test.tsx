/// <reference types="bun" />

// The builder's merc poster: the class title is laid out above the 3D stage,
// not over it, so the merc (a raised weapon, a tall hat) can never cross it.

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { MercPoster } from "./merc-poster";

const TITLE_BLOCK = /<div class="([^"]*)" data-poster-title="">/;
const STAGE_BLOCK = /<div class="([^"]*)" data-poster-stage="">/;
const POSTER = /<div class="([^"]*\bisolate\b[^"]*)"/;

describe("merc poster", () => {
	const html = renderToStaticMarkup(
		<MercPoster name="Rocket Jumper" spec={{ cls: "soldier" }} />
	);

	test("stacks the title above the stage", () => {
		expect(POSTER.exec(html)?.[1]?.split(" ")).toEqual(
			expect.arrayContaining(["flex", "flex-col"])
		);
		const title = html.indexOf("data-poster-title");
		const stage = html.indexOf("data-poster-stage");
		expect(title).toBeGreaterThan(-1);
		expect(stage).toBeGreaterThan(title);
	});

	test("the title is in the flow, the stage takes the rest", () => {
		const titleClass = TITLE_BLOCK.exec(html)?.[1] ?? "";
		expect(titleClass.split(" ")).toContain("shrink-0");
		expect(titleClass).not.toContain("absolute");
		const stageClass = STAGE_BLOCK.exec(html)?.[1] ?? "";
		expect(stageClass.split(" ")).toEqual(
			expect.arrayContaining(["relative", "flex-1", "min-h-0"])
		);
	});

	test("the class picture is in the first HTML", () => {
		const stage = html.slice(html.indexOf("data-poster-stage"));
		expect(stage).toContain('src="/art/classes/soldier-red.webp"');
		// The largest picture of the page: ahead of the scripts (#1459).
		expect(stage).toContain('fetchPriority="high"');
		expect(stage).toContain("Getting dressed");
		expect(stage).not.toContain("<canvas");
	});

	test("the class name and the loadout name sit in the title block", () => {
		const titleBlock = html.slice(
			html.indexOf("data-poster-title"),
			html.indexOf("data-poster-stage")
		);
		expect(titleBlock).toContain("Soldier");
		expect(titleBlock).toContain("Rocket Jumper");
		expect(html.slice(html.indexOf("data-poster-stage"))).not.toContain(
			"Rocket Jumper"
		);
	});
});

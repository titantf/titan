import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { FLAIR_KINDS, flairOfKind } from "@hype/contracts/flair-catalog";

import { bannerClass, flairSlug, nameStyleClass } from "./flair-model";

const NETWORK_URL_RE = /url\(["']?https?:/u;

const css = ["../../flair.css", "../../flair-warpaints.css"]
	.map((f) => readFileSync(new URL(f, import.meta.url), "utf8"))
	.join("\n");

describe("avatar backdrops", () => {
	test("every backdrop in the catalogue has a drawing in the CSS", () => {
		for (const item of flairOfKind("backdrop")) {
			expect(css).toContain(`.flair-backdrop--${flairSlug(item.id)}`);
		}
	});

	test("animated backdrops have a rule for their motion", () => {
		for (const item of flairOfKind("backdrop").filter((i) => i.animated)) {
			expect(css).toContain(
				`.flair-backdrop--${flairSlug(item.id)}.flair-anim`
			);
		}
	});

	test("moving banners and name styles have a rule for their motion", () => {
		for (const kind of ["banner", "nameStyle"] as const) {
			const prefix = kind === "banner" ? "flair-banner" : "flair-name";
			for (const item of flairOfKind(kind).filter((i) => i.animated)) {
				expect(css).toContain(`.${prefix}--${flairSlug(item.id)}.flair-anim`);
			}
		}
	});

	test("every kind has at least one moving item", () => {
		for (const kind of FLAIR_KINDS) {
			expect(flairOfKind(kind).some((i) => i.animated)).toBe(true);
		}
	});

	test("moving banners and name styles get the motion class", () => {
		expect(bannerClass("banner-searchlights")).toContain("flair-anim");
		expect(nameStyleClass("name-shine")).toContain("flair-anim");
		expect(bannerClass("banner-dots")).not.toContain("flair-anim");
	});

	test("war paints load nothing from the network", () => {
		const warpaints = readFileSync(
			new URL("../../flair-warpaints.css", import.meta.url),
			"utf8"
		);
		expect(warpaints).not.toMatch(NETWORK_URL_RE);
	});
});

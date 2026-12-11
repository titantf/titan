import { describe, expect, test } from "bun:test";

import {
	bannerClass,
	drawsFlair,
	flairSlug,
	isAnimated,
	nameplateClass,
	nameStyleClass,
	othersOffRule,
	ownerAttr,
	safeSteamId,
	tryOn,
	wornFlair,
	wornId,
} from "./flair-model";

const ME = "76561198000000001";
const OTHER = "76561198000000002";

describe("flair model", () => {
	test("wornFlair keeps known ids of the right kind, null when empty", () => {
		expect(wornFlair(null)).toBeNull();
		expect(wornFlair({})).toBeNull();
		expect(wornFlair({ hat: "frame-ring" })).toBeNull();
		expect(wornFlair({ frame: "frame-ring", hat: "hat-nope" })).toEqual({
			frame: "frame-ring",
		});
	});

	test("wornId refuses an id in the wrong slot", () => {
		expect(wornId({ hat: "hat-crown" }, "hat")).toBe("hat-crown");
		expect(wornId({ frame: "hat-crown" }, "frame")).toBeUndefined();
		expect(wornId(undefined, "hat")).toBeUndefined();
	});

	test("class names come from the id without its prefix", () => {
		expect(flairSlug("frame-ember")).toBe("ember");
		expect(flairSlug("plain")).toBe("plain");
		expect(nameStyleClass("name-mono")).toBe("flair-name flair-name--mono");
		expect(nameStyleClass(undefined)).toBe("");
		expect(nameplateClass("plate-slate")).toBe(
			"flair-plate flair-plate--slate"
		);
		expect(nameplateClass("plate-scan")).toBe(
			"flair-plate flair-plate--scan flair-anim"
		);
		expect(bannerClass("banner-dots")).toBe("flair-banner flair-banner--dots");
		expect(isAnimated("frame-spectrum")).toBe(true);
		expect(isAnimated("frame-ring")).toBe(false);
	});

	test("only a SteamID64 reaches the stylesheet", () => {
		expect(safeSteamId(ME)).toBe(ME);
		expect(safeSteamId("1]{}x")).toBe("");
		expect(safeSteamId(null)).toBe("");
		expect(ownerAttr(ME)).toBe(`u${ME}`);
		expect(ownerAttr("not an id")).toBe("u");
	});

	test("the off rule spares the viewer's own flair", () => {
		const rule = othersOffRule(ME);
		expect(rule).toContain(`:not([data-flair-owner=u${ME}])`);
		expect(rule).toContain("html[data-flair-others=off]");
		expect(othersOffRule("x</style>")).not.toContain("</style>");
		expect(othersOffRule(null)).not.toContain(":not(");
	});

	test("with others off, only the viewer's flair hat hides their Santa hat", () => {
		expect(othersOffRule(ME)).toContain(
			`html[data-flair-others=off] [data-flair-hat][data-flair-owner=u${ME}] [data-season-decor]{display:none}`
		);
		expect(othersOffRule(null)).not.toContain("data-season-decor");
		expect(othersOffRule("x</style>")).not.toContain("data-season-decor");
	});

	test("drawsFlair follows the same rule as the CSS", () => {
		expect(drawsFlair(OTHER, ME, true)).toBe(true);
		expect(drawsFlair(OTHER, ME, false)).toBe(false);
		expect(drawsFlair(ME, ME, false)).toBe(true);
		expect(drawsFlair(ME, null, false)).toBe(false);
	});

	test("tryOn swaps one kind for the preview", () => {
		const worn = { frame: "frame-ring", hat: "hat-party" };
		expect(tryOn(worn, undefined)).toBe(worn);
		expect(tryOn(worn, { id: "hat-crown", kind: "hat" })).toEqual({
			frame: "frame-ring",
			hat: "hat-crown",
		});
		expect(tryOn(worn, { id: null, kind: "frame" })).toEqual({
			hat: "hat-party",
		});
	});
});

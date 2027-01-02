/// <reference types="bun" />
// Every rebirth on one timeline (#7003).
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { RebirthRules } from "./rebirth-parts";

test("the rebirths a player has are done, with their own one marked", () => {
	const html = renderToStaticMarkup(<RebirthRules have={2.4} />);
	expect(html).toContain("Rebirth 1 of 5, done.");
	expect(html).toContain("Rebirth 2 of 5, done, you are here.");
	expect(html).toContain("Rebirth 3 of 5, not started.");
	expect(html).toContain("2.5x career XP");
});

test("a visitor sees the rules without a place on them", () => {
	const html = renderToStaticMarkup(<RebirthRules />);
	expect(html).not.toContain("aria-current");
	expect(html).toContain("Rebirth 1 of 5, not started.");
});

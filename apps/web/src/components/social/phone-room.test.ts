/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const SRC = new URL("../../", import.meta.url);
const SITE = new URL("../../../../../packages/site/src/", import.meta.url);

const read = (path: string, root = SRC) =>
	readFileSync(new URL(path, root), "utf8");

/** What fits in a full width box of a 390 wide phone. */
const PHONE_HINT = 32;

const HINT = /placeholder\s?=\s?"([^"]+)"/;

/** The hint of the first text box in a file. */
const hintOf = (source: string) => source.match(HINT)?.[1] ?? "";

describe("a hint fits its box on a phone", () => {
	const hints = {
		composer: hintOf(read("components/social/composer-card.tsx", SITE)),
		orders: hintOf(read("components/commerce/orders-view.tsx")),
	};

	for (const [box, hint] of Object.entries(hints)) {
		test(box, () => {
			expect(hint).not.toBe("");
			expect(hint.length).toBeLessThanOrEqual(PHONE_HINT);
		});
	}
});

test("the faces of who is online leave room for their hats", () => {
	const block = read("components/social/home-rail.tsx")
		.split("{online.length > 0 ? (")[1]
		?.split("online.slice(")[0];
	expect(block).toContain('className="mb-4 ');
	expect(block).toContain('className="flex flex-wrap gap-x-2.5 gap-y-3.5"');
});

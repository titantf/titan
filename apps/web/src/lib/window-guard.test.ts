/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * `aria-modal` only says that the page behind a window is out of reach. A
 * window of packages/ui (Dialog, Sheet, FullWindow) makes it so: Tab stays in
 * it and focus goes back to its button. One drawn by hand is found here.
 */
const SRC = join(import.meta.dir, "..");
const CODE = /(?<!\.test)\.tsx$/;
const SAYS_MODAL = /aria-modal=/;

/** Drawn in the room it belongs to; the calendar moves the focus back. */
const BY_HAND = ["components/xmas/advent/reveal.tsx"];

describe("windows over the page", () => {
	test("come from packages/ui", () => {
		const own = readdirSync(SRC, { recursive: true })
			.map((file) => String(file).replaceAll("\\", "/"))
			.filter(
				(file) =>
					CODE.test(file) &&
					SAYS_MODAL.test(readFileSync(join(SRC, file), "utf8"))
			);
		expect(own).toEqual(BY_HAND);
	});
});

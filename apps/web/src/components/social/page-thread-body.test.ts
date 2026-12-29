/// <reference types="bun" />
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const PADDED_CARD = /<Card className="[^"]*\bpx-/;

const read = (path: string) =>
	readFileSync(new URL(path, import.meta.url), "utf8");

test("a page's comments start in line with the cards above", () => {
	for (const path of [
		"./page-thread-body.tsx",
		"../casino/giveaway-detail.tsx",
	]) {
		expect(read(path)).toContain("<Comments");
		expect(read(path)).not.toMatch(PADDED_CARD);
	}
});

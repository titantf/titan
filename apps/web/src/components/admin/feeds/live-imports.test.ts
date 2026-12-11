/// <reference types="bun" />

/**
 * The staff "News feeds" page reads the staff API only: nothing it reaches,
 * type-only imports included, may come from the dev preview's sample feeds.
 */

import { describe, expect, test } from "bun:test";
import { basename, join } from "node:path";

import { forbiddenImportChains } from "@/lib/testing/import-graph";

const SRC = join(import.meta.dir, "../../..");
const SAMPLE_FILE = /^sample-/u;

describe("the staff news feeds page", () => {
	test("imports no sample feeds", () => {
		const chains = forbiddenImportChains(
			[join(SRC, "app/(admin)/admin/feeds/page.tsx")],
			(file) => SAMPLE_FILE.test(basename(file)),
			SRC
		);
		expect(chains.map((chain) => chain.join(" -> "))).toEqual([]);
	});
});

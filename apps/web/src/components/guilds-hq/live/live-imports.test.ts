/// <reference types="bun" />

/**
 * Real guild pages draw real data only: nothing the live guild pages reach,
 * type-only imports included, may come from the dev preview's sample.
 */

import { describe, expect, test } from "bun:test";
import { basename, join } from "node:path";

import {
	forbiddenImportChains,
	isInside,
	sourceFiles,
} from "@/lib/testing/import-graph";

const SRC = join(import.meta.dir, "../../..");
const SAMPLE = join(SRC, "components/guilds-hq/sample");

describe("live guild pages", () => {
	test("import nothing from the guilds sample", () => {
		const pages = sourceFiles(
			join(SRC, "app/(site)/guilds"),
			(file) => basename(file) === "page.tsx"
		);
		const live = sourceFiles(join(SRC, "components/guilds-hq/live"));
		expect(pages.length).toBeGreaterThan(0);
		expect(live.length).toBeGreaterThan(0);
		const chains = forbiddenImportChains(
			[...pages, ...live],
			(file) => isInside(SAMPLE, file),
			SRC
		);
		expect(chains.map((chain) => chain.join(" -> "))).toEqual([]);
	});
});

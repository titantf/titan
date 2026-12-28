/// <reference types="bun" />
/**
 * The banner of /contracts is the largest thing on a phone's first screen. A
 * loading screen in the first HTML held it back on a slow phone (#1459), so a
 * full load has none; only a click inside the site shows one.
 */
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const HUB = join(import.meta.dir, "../../app/(site)/contracts/(hub)");
const PAGE = readFileSync(join(HUB, "(saved)/page.tsx"), "utf8");

test("a full load of /contracts gets the page itself, not a loading screen", () => {
	for (const dir of ["(saved)", ".", "..", "../.."]) {
		expect(existsSync(join(HUB, dir, "loading.tsx"))).toBe(false);
	}
	expect(PAGE).toContain('get("sec-fetch-dest") === "empty"');
	expect(PAGE).toContain('<HubLoading tab="market" />');
});

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { FLAG_FILE_NAMES, flagFile } from "./flags";

const DIR = join(import.meta.dir, "../../public/flags");
const ACTIVE_CONTENT_RE = /<script|<foreignObject|<image|\son\w+\s*=/iu;

describe("flagFile", () => {
	test("maps a code in any case to its file", () => {
		expect(flagFile("SG")).toBe("sg");
		expect(flagFile(" kr ")).toBe("kr");
		expect(flagFile("XK")).toBe("xk");
	});

	test("maps the legacy UK server id to the GB flag", () => {
		expect(flagFile("UK")).toBe("gb");
	});

	test("gives null for no code, a name, or a code without a picture", () => {
		expect(flagFile(null)).toBeNull();
		expect(flagFile("")).toBeNull();
		expect(flagFile("Singapore")).toBeNull();
		expect(flagFile("AN")).toBeNull();
		expect(flagFile("../sg")).toBeNull();
	});
});

describe("public/flags", () => {
	const files = readdirSync(DIR)
		.filter((name) => name.endsWith(".svg"))
		.map((name) => name.slice(0, -4));

	test("holds exactly the listed flags", () => {
		expect([...files].sort()).toEqual([...FLAG_FILE_NAMES].sort());
	});

	test("ships the licence of the flag set", () => {
		expect(readFileSync(join(DIR, "LICENSE"), "utf8")).toContain("MIT");
	});

	test("has no scripts or embedded content in any flag", () => {
		for (const name of files) {
			const svg = readFileSync(join(DIR, `${name}.svg`), "utf8");
			expect(ACTIVE_CONTENT_RE.test(svg)).toBe(false);
		}
	});
});

/// <reference types="bun" />
// One way to load the 3D stage late: a place with its own `import()` of it
// takes its whole page away when that file does not load (#3456).
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dir, "../..");
const LATE = /import\(\s*"[^"]*\/merc-stage-view"\s*\)/;

test("only merc-stage-late.tsx loads the 3D stage late", () => {
	const own = readdirSync(SRC, { recursive: true })
		.map((file) => String(file).replaceAll("\\", "/"))
		.filter((file) => file.endsWith(".tsx"))
		.filter((file) => LATE.test(readFileSync(join(SRC, file), "utf8")));
	expect(own).toEqual(["components/tf2/merc-stage-late.tsx"]);
});

/// <reference types="bun" />
// On a tablet a wide window went from one side of the screen to the other: its
// own `sm:max-w-*` replaces the max width that keeps the margin.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cn } from "cn";

const SOURCE = readFileSync(join(import.meta.dir, "dialog.tsx"), "utf8");
const POPUP = /"(motion-modal [^"]*)"/;

test("a wide window keeps a margin at the sides of a tablet", () => {
	const classes = cn(SOURCE.match(POPUP)?.[1], "sm:max-w-5xl").split(" ");
	expect(classes).toContain("sm:max-w-5xl");
	expect(classes).toContain("md:w-[calc(100%-2rem)]");
});

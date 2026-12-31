/// <reference types="bun" />

/**
 * How long a map runs, when a boost is free again and when a raid ends are
 * times of titan.tf, so the server pages count with its clock and not with the
 * one of the PC, which can be minutes off. If this fails: use `useServerNow`
 * (hooks/use-server-now.ts) in the file it names.
 */

import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const CODE = /\.tsx?$/;
const DEVICE_CLOCK = /hooks\/use-now["']|setNow\(\s*Date\.now\(\)/;

test("the server pages count with titan.tf's clock", () => {
	const files = readdirSync(import.meta.dir, {
		encoding: "utf8",
		recursive: true,
	}).filter((name) => CODE.test(name) && !name.includes(".test."));
	expect(files).toContain("server-rotation.tsx");
	expect(
		files.filter((name) =>
			DEVICE_CLOCK.test(readFileSync(join(import.meta.dir, name), "utf8"))
		)
	).toEqual([]);
});

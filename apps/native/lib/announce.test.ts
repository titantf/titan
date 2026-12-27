/// <reference types="bun" />
// A toast is a live region, and iOS has none: without an announcement
// VoiceOver never says that a purchase or a trade worked.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const SOURCE = /(?<!\.test)\.tsx?$/;

const sources = ["app", "components", "hooks"].flatMap((folder) =>
	readdirSync(join(ROOT, folder), { encoding: "utf8", recursive: true })
		.filter((path) => SOURCE.test(path))
		.map((path) => join(folder, path))
);
const count = (text: string, part: RegExp) => text.match(part)?.length ?? 0;

describe("toasts on iOS", () => {
	test("every toast is also announced", () => {
		const silent = sources.filter((path) => {
			const text = readFileSync(join(ROOT, path), "utf8");
			return (
				count(text, /\btoast\.show\(/g) >
				count(text, /\b(?:announceOnIos|announceForAccessibility)\(/g)
			);
		});
		expect(sources.length).toBeGreaterThan(0);
		expect(silent).toEqual([]);
	});
});

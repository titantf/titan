import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { CLASS_PAINTS, classAvatar, TF_CLASSES } from "./class-avatar";

describe("classAvatar", () => {
	test("gives the same player the same class and paint", () => {
		expect(classAvatar("Titan")).toEqual(classAvatar("Titan"));
		expect(classAvatar("  titan ")).toEqual(classAvatar("Titan"));
	});

	test("handles a missing name", () => {
		expect(TF_CLASSES).toContain(classAvatar(null).tfClass);
		expect(CLASS_PAINTS).toContain(classAvatar(undefined).tones);
	});

	test("spreads players over every class and paint", () => {
		const classes = new Set<string>();
		const paints = new Set<string>();
		for (let i = 0; i < 400; i += 1) {
			const pick = classAvatar(`player ${i}`);
			classes.add(pick.tfClass);
			paints.add(pick.tones.base);
		}
		expect(classes.size).toBe(TF_CLASSES.length);
		expect(paints.size).toBe(CLASS_PAINTS.length);
	});

	test("has a silhouette file for every class", () => {
		for (const tfClass of TF_CLASSES) {
			expect(
				existsSync(
					join(import.meta.dir, "../../public/avatars/class", `${tfClass}.svg`)
				)
			).toBe(true);
		}
	});
});

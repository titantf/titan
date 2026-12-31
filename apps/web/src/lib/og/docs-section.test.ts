/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { docsSection } from "./docs-section";

describe("docsSection", () => {
	const title = "Profile, settings and stats";
	const menu = "Developer reference";

	test("names the inner folder, so two pages with one title differ", () => {
		const over = (folder: string, name: string) =>
			docsSection({ folder, menu, slug: ["developer", name, "stats"], title });
		expect(over("Commands", "commands")).toBe("Commands");
		expect(over("Config", "config")).toBe("Config");
	});

	test("names the menu section of a page one level down", () => {
		expect(
			docsSection({
				folder: "Casino overview",
				menu: "Casino",
				slug: ["casino", "titan-farm"],
				title: "Titan Farm",
			})
		).toBe("Casino");
	});

	test("says nothing over a section's own page, or the title twice", () => {
		expect(
			docsSection({
				menu: "Casino",
				slug: ["casino"],
				title: "Casino overview",
			})
		).toBeNull();
		expect(
			docsSection({ menu: "Servers", slug: ["servers", "x"], title: "Servers" })
		).toBeNull();
		expect(docsSection({ slug: ["a", "b"], title: "B" })).toBeNull();
	});
});

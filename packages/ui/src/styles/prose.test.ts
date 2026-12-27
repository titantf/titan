/// <reference types="bun" />
import { expect, test } from "bun:test";

import prose from "./prose";

const { typography } = prose.config.theme;
const selectors = Object.values(typography).flatMap(({ css }) =>
	[css].flat().flatMap((rules) => Object.keys(rules))
);

test("no rule of prose starts at any element and ends at any element", () => {
	expect(selectors.filter((selector) => selector.includes("+ *"))).toEqual([]);
});

test("what follows a heading or a line still loses its top margin", () => {
	for (const size of ["sm", "base", "lg"]) {
		const rules = Object.assign({}, ...[typography[size]?.css ?? []].flat());
		for (const before of ["hr", "h2", "h3", "h4"]) {
			const selector = Object.keys(rules).find((one) =>
				one.startsWith(`${before} + :is(p, ul,`)
			);
			expect(selector, `${size} ${before}`).toBeDefined();
			expect(rules[selector ?? ""]).toEqual({ marginTop: "0" });
		}
	}
});

test("a class that changes on a box does not touch the text inside it", () => {
	const made: string[] = [];
	const variants: string[] = [];
	const api = {
		addComponents: (groups: Record<string, unknown>[]) => {
			made.push(JSON.stringify(groups));
		},
		addVariant: (_name: string, selector: string) => {
			variants.push(selector);
		},
		prefix: (selector: string) => selector,
		theme: () => typography,
	};
	prose.handler(api);
	const all = [...made, ...variants].join("\n");
	expect(variants.length).toBeGreaterThan(20);
	expect(all).toContain(":not(:where(.not-prose,.not-prose *))");
	expect(all).not.toContain('not-prose\\"]');
	expect(all).not.toContain('[class~="not-prose"]');
});
